import { Expo, type ExpoPushMessage } from 'expo-server-sdk';
import cron from 'node-cron';
import { prisma } from '../db/prisma';
import { env } from '../config/env';
import { isNepseMarketHours, refreshLiveQuotes } from './nepseDataService';
import { createLogger } from '../utils/logger';

const expo = new Expo();
const log = createLogger('alert-worker');
let workerRunning = false;

export interface AlertCheckResult {
  checkedLots: number;
  triggeredCount: number;
  pushesSent: number;
  skippedReason?: string;
}

/**
 * Pure check deciding whether a holding lot should trigger a target-price alert.
 * Triggers when ltp >= targetSellPrice and either never alerted or target/price rose meaningfully since last alert.
 */
export function shouldTriggerPriceAlert(params: {
  alertEnabled: boolean;
  ltp: number;
  targetSellPrice: number;
  lastAlertedPrice: number | null;
  lastAlertedAt: Date | null;
  now?: Date;
  cooldownHours?: number;
}): boolean {
  const {
    alertEnabled,
    ltp,
    targetSellPrice,
    lastAlertedPrice,
    lastAlertedAt,
    now = new Date(),
    cooldownHours = 12,
  } = params;

  if (!alertEnabled || ltp <= 0 || targetSellPrice <= 0) return false;
  if (ltp < targetSellPrice) return false;

  if (!lastAlertedAt || lastAlertedPrice === null) {
    return true;
  }

  const hoursSinceLast = (now.getTime() - lastAlertedAt.getTime()) / (1000 * 60 * 60);
  if (hoursSinceLast < cooldownHours) {
    // Still within cooldown unless price jumped another +3% above last alerted price
    return ltp >= lastAlertedPrice * 1.03;
  }

  return true;
}

export async function sendExpoPushMessages(messages: ExpoPushMessage[]): Promise<number> {
  const validMessages = messages.filter((m) =>
    typeof m.to === 'string' ? Expo.isExpoPushToken(m.to) : false,
  );
  if (!validMessages.length) return 0;

  let sent = 0;
  const chunks = expo.chunkPushNotifications(validMessages);
    for (const chunk of chunks) {
    try {
      const tickets = await expo.sendPushNotificationsAsync(chunk);
      const okCount = tickets.filter((t) => t.status === 'ok').length;
      const errTickets = tickets.filter((t) => t.status !== 'ok');
      if (errTickets.length) {
        log.warn('Some Expo push tickets failed', { errTickets });
      }
      sent += okCount;
    } catch (err) {
      log.error('Expo push dispatch failed', { error: err as Error });
    }
  }
  return sent;
}

export async function runPriceAlertCheck(options: {
  ignoreMarketHours?: boolean;
  userId?: string;
} = {}): Promise<AlertCheckResult> {
  if (workerRunning) {
    return { checkedLots: 0, triggeredCount: 0, pushesSent: 0, skippedReason: 'already_running' };
  }

  if (!options.ignoreMarketHours && env.enforceMarketHours && !isNepseMarketHours()) {
    return { checkedLots: 0, triggeredCount: 0, pushesSent: 0, skippedReason: 'outside_market_hours' };
  }

  workerRunning = true;
  try {
    const lots = await prisma.holdingLot.findMany({
      where: {
        alertEnabled: true,
        ...(options.userId ? { userId: options.userId } : {}),
      },
      include: {
        user: {
          include: {
            pushDevices: { where: { active: true } },
          },
        },
      },
    });

    if (!lots.length) {
      return { checkedLots: 0, triggeredCount: 0, pushesSent: 0 };
    }

    const { quotes } = await refreshLiveQuotes(true);
    let triggeredCount = 0;
    let pushesSent = 0;
    const now = new Date();

    for (const lot of lots) {
      const quote = quotes.get(lot.symbol.toUpperCase());
      if (!quote) continue;

      const trigger = shouldTriggerPriceAlert({
        alertEnabled: lot.alertEnabled,
        ltp: quote.ltp,
        targetSellPrice: lot.targetSellPrice,
        lastAlertedPrice: lot.lastAlertedPrice,
        lastAlertedAt: lot.lastAlertedAt,
        now,
      });

      if (!trigger) continue;

      triggeredCount += 1;
      const message = `${lot.symbol} hit Rs. ${quote.ltp.toFixed(2)}, exceeding your target selling price of Rs. ${lot.targetSellPrice.toFixed(2)}!`;

      const pushMessages: ExpoPushMessage[] = lot.user.pushDevices
        .filter((d) => Expo.isExpoPushToken(d.expoPushToken))
        .map((d) => ({
          to: d.expoPushToken,
          sound: 'default',
          channelId: 'price-alerts',
          priority: 'high',
          title: `Target Reached: ${lot.symbol}`,
          body: message,
          data: { symbol: lot.symbol, ltp: quote.ltp, targetPrice: lot.targetSellPrice },
        }));

      const sentNow = await sendExpoPushMessages(pushMessages);
      pushesSent += sentNow;

      await prisma.$transaction([
        prisma.holdingLot.update({
          where: { id: lot.id },
          data: { lastAlertedPrice: quote.ltp, lastAlertedAt: now },
        }),
        prisma.priceAlertLog.create({
          data: {
            userId: lot.userId,
            holdingLotId: lot.id,
            symbol: lot.symbol,
            targetPrice: lot.targetSellPrice,
            triggeredPrice: quote.ltp,
            message,
            pushSent: sentNow > 0,
          },
        }),
      ]);
    }

    return { checkedLots: lots.length, triggeredCount, pushesSent };
  } finally {
    workerRunning = false;
  }
}

export function startAlertScheduler(): void {
  log.info('Starting NEPSE price-target alert scheduler (every 1 minute)', {
    enforceMarketHours: env.enforceMarketHours,
  });
  // Runs every minute; internally skips when outside NEPSE market hours (unless ENFORCE_MARKET_HOURS=false)
  cron.schedule('* * * * *', async () => {
    try {
      const res = await runPriceAlertCheck();
      if (res.triggeredCount > 0) {
        log.info('Alert scheduler triggered notifications', { ...res });
      } else {
        log.debug('Alert scheduler tick completed', { ...res });
      }
    } catch (err) {
      log.error('Alert scheduler tick failed', { error: err as Error });
    }
  });
}
