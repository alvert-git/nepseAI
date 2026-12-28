import cron from 'node-cron';
import { prisma } from '../db/prisma';
import { env } from '../config/env';
import { createLogger } from '../utils/logger';
import { adjustForCorporateActions, computeSignal, type Candle } from './signalEngine';

const log = createLogger('price-history');
const DAY_MS = 86_400_000;
const NST_OFFSET_MS = (5 * 60 + 45) * 60_000;
const CLOSE_READY_MINUTE = 15 * 60 + 5; // prices before 15:05 NST are not final
const LOOKBACK_DAYS = 10;
const REQUEST_GAP_MS = 150;
const DOWNLOADS_AT_ONCE = 3;
let running = false;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const toDate = (day: string) => new Date(`${day}T00:00:00Z`);
const toDay = (date: Date) => date.toISOString().slice(0, 10);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

interface NepseRow {
  symbol?: string;
  securityName?: string;
  securityId?: number;
  businessDate: string;
  openPrice: number;
  highPrice: number;
  lowPrice: number;
  closePrice: number;
  previousDayClosePrice: number | null;
  totalTradedQuantity: number;
  totalTradedValue: number;
  totalTrades: number;
  security?: { instrumentType?: { code?: string } };
}

async function createNepseClient(): Promise<any> {
  const mod = (await import('@rumess/nepse-api')) as Record<string, any>;
  const NepseClass = mod.Nepse || mod.default?.Nepse || mod.default;
  const nepse = new NepseClass();
  nepse.setTLSVerification?.(env.nepseTlsVerify);
  return nepse;
}

function toPriceRow(symbol: string, r: NepseRow) {
  return {
    symbol,
    date: toDate(r.businessDate),
    open: num(r.openPrice),
    high: num(r.highPrice),
    low: num(r.lowPrice),
    close: num(r.closePrice),
    prevClose: r.previousDayClosePrice == null ? null : num(r.previousDayClosePrice),
    volume: num(r.totalTradedQuantity),
    turnover: num(r.totalTradedValue),
    trades: Math.round(num(r.totalTrades)),
  };
}

/** Recent calendar days whose closing prices should be final, oldest first. */
export function completedDays(now: Date = new Date(), lookback = LOOKBACK_DAYS): string[] {
  const nst = new Date(now.getTime() + NST_OFFSET_MS);
  const minute = nst.getUTCHours() * 60 + nst.getUTCMinutes();
  const newest = minute >= CLOSE_READY_MINUTE ? 0 : 1;
  const days: string[] = [];
  for (let back = newest + lookback - 1; back >= newest; back -= 1) {
    days.push(toDay(new Date(nst.getTime() - back * DAY_MS)));
  }
  return days;
}

/** Saves whole-market prices for recent days. The newest day is refetched so late corrections are kept. */
async function syncRecentDays(nepse: any): Promise<number> {
  const days = completedDays();
  const saved = new Set(
    (
      await prisma.dailyPrice.groupBy({ by: ['date'], where: { date: { gte: toDate(days[0]) } }, _count: true })
    )
      // A day only counts as saved when it covers the market, not just a few backfilled shares.
      .filter((g) => g._count >= 100)
      .map((g) => toDay(g.date)),
  );
  let savedDays = 0;
  for (const day of days) {
    if (saved.has(day) && day !== days[days.length - 1]) continue;
    let page: { content?: NepseRow[] } | null = null;
    try {
      page = await nepse.getTodaysPriceVolumeHistory({ businessDate: day, size: 500 }); // NEPSE rejects larger pages
    } catch (err) {
      log.warn('Could not fetch one trading day; will retry on the next run', { day, error: err as Error });
    }
    const rows = (page?.content ?? []).filter((r) => r.symbol && num(r.closePrice) > 0);
    await sleep(REQUEST_GAP_MS);
    if (!rows.length) continue; // weekend or holiday
    const symbols = rows.map((r) => r.symbol!.toUpperCase());
    await prisma.$transaction([
      prisma.security.createMany({
        data: rows.map((r) => ({
          symbol: r.symbol!.toUpperCase(),
          name: r.securityName || r.symbol!,
          nepseId: r.securityId ?? null,
        })),
        skipDuplicates: true,
      }),
      prisma.dailyPrice.deleteMany({ where: { date: toDate(day), symbol: { in: symbols } } }),
      prisma.dailyPrice.createMany({ data: rows.map((r) => toPriceRow(r.symbol!.toUpperCase(), r)) }),
    ]);
    savedDays += 1;
  }
  return savedDays;
}

/** Downloads about a year of history for shares that have none, or for all after a long gap. */
async function backfillHistory(nepse: any, everything: boolean): Promise<{ done: number; failed: number }> {
  const targets = await prisma.security.findMany({
    where: { nepseId: { not: null }, ...(everything ? {} : { historySyncedAt: null }) },
  });
  let done = 0;
  let failed = 0;
  const queue = [...targets];
  const worker = async () => {
    for (let target = queue.shift(); target; target = queue.shift()) {
      try {
        const page = await nepse.requestGETAPI(
          `${nepse.apiEndpoints.security_price_volume_history}${target.nepseId}?size=500`,
        );
        const rows = ((page?.content ?? []) as NepseRow[]).filter((r) => num(r.closePrice) > 0);
        await prisma.$transaction([
          prisma.dailyPrice.createMany({ data: rows.map((r) => toPriceRow(target.symbol, r)), skipDuplicates: true }),
          prisma.security.update({
            where: { symbol: target.symbol },
            data: {
              historySyncedAt: new Date(),
              instrumentType: rows[0]?.security?.instrumentType?.code ?? target.instrumentType,
            },
          }),
        ]);
        done += 1;
      } catch (err) {
        failed += 1;
        log.warn('History download failed; will retry on the next run', { symbol: target.symbol, error: err as Error });
      }
      await sleep(REQUEST_GAP_MS);
    }
  };
  await Promise.all(Array.from({ length: DOWNLOADS_AT_ONCE }, worker));
  return { done, failed };
}

/** Ordinary shares only: excludes debentures, mutual funds and promoter shares. */
export async function loadAllEquityCandles(): Promise<Map<string, Candle[]>> {
  const equities = await prisma.security.findMany({
    where: { instrumentType: 'EQ', NOT: { name: { contains: 'promoter', mode: 'insensitive' } } },
    select: { symbol: true },
  });
  const rows = await prisma.dailyPrice.findMany({
    where: {
      symbol: { in: equities.map((e) => e.symbol) },
      date: { gte: new Date(Date.now() - 370 * DAY_MS) },
    },
    orderBy: [{ symbol: 'asc' }, { date: 'asc' }],
  });
  const series = new Map<string, Candle[]>();
  for (const { symbol, date, open, high, low, close, prevClose, volume, turnover } of rows) {
    const list = series.get(symbol) ?? [];
    list.push({ date: toDay(date), open, high, low, close, prevClose, volume, turnover });
    series.set(symbol, list);
  }
  return series;
}

export async function computeAndSaveSignals(): Promise<number> {
  const series = await loadAllEquityCandles();
  const latest = [...series.values()].reduce((max, c) => (c[c.length - 1].date > max ? c[c.length - 1].date : max), '');
  let saved = 0;
  for (const [symbol, candles] of series) {
    // A share that did not trade on the latest day keeps its earlier signal.
    if (candles[candles.length - 1].date !== latest) continue;
    const signal = computeSignal(adjustForCorporateActions(candles));
    if (!signal) continue;
    const { action, score, close, liquid, asOf, ...details } = signal;
    const data = { action, score, close, liquid, details: details as object };
    const date = toDate(asOf);
    await prisma.shareSignal.upsert({
      where: { symbol_date: { symbol, date } },
      create: { symbol, date, ...data },
      update: data,
    });
    saved += 1;
  }
  return saved;
}

export async function syncPricesAndSignals(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const newest = await prisma.dailyPrice.aggregate({ _max: { date: true } });
    const gapTooLong =
      !!newest._max.date && Date.now() - newest._max.date.getTime() > (LOOKBACK_DAYS - 1) * DAY_MS;
    const nepse = await createNepseClient();
    const daysSaved = await syncRecentDays(nepse);
    const history = await backfillHistory(nepse, gapTooLong);
    const signals = await computeAndSaveSignals();
    log.info('Price history and signals updated', { daysSaved, ...history, signals });
  } catch (err) {
    log.error('Price history update failed', { error: err as Error });
  } finally {
    running = false;
  }
}

export function startPriceHistoryScheduler(): void {
  const options = { timezone: 'Asia/Kathmandu' };
  // Just after close, again shortly after, and in the evening in case NEPSE publishes late.
  cron.schedule('10,30 15 * * *', () => void syncPricesAndSignals(), options);
  cron.schedule('0 18 * * *', () => void syncPricesAndSignals(), options);
  void syncPricesAndSignals(); // catch up after a restart
}
