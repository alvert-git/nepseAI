import { Router } from 'express';
import { prisma } from '../db/prisma';
import { env } from '../config/env';
import { requireAuth } from '../middleware/auth';
import { hasBackupAi } from '../services/backupAi';
import { adviseBuying, type BuySignal } from '../services/buyAdvisor';
import { adviseHolding } from '../services/holdingAdvisor';
import { getQuoteForSymbol } from '../services/nepseDataService';
import { getCompanyIntel, type CompanyIntel } from '../services/nepseNewsService';
import { getSavedReading, readNewsWithin, type FullNewsReading } from '../services/newsReader';
import { asyncHandler } from '../utils/asyncHandler';
import { createLogger } from '../utils/logger';
import { buildUserPortfolioSnapshot } from './portfolio';

const router = Router();
const log = createLogger('advice-route');
router.use(requireAuth);

const SIGNAL_MAX_AGE_DAYS = 10;
const NEWS_WAIT_MS = 20_000;
type Share = Awaited<ReturnType<typeof buildUserPortfolioSnapshot>>['shares'][number];

/** Latest signal per share, ignoring ones too old to rely on. */
async function latestSignals(symbols: string[]): Promise<Map<string, BuySignal>> {
  const rows = await prisma.shareSignal.findMany({
    where: {
      symbol: { in: symbols },
      date: { gte: new Date(Date.now() - SIGNAL_MAX_AGE_DAYS * 86_400_000) },
    },
    orderBy: { date: 'asc' },
  });
  return new Map(
    rows.map((row) => [
      row.symbol,
      {
        ...(row.details as unknown as Pick<BuySignal, 'stopLoss' | 'buyZone' | 'sellZone' | 'reasons'>),
        action: row.action as BuySignal['action'],
        asOf: row.date.toISOString().slice(0, 10),
        liquid: row.liquid,
      },
    ]),
  );
}

function buildAdvice(
  share: Share,
  signal: BuySignal | null,
  intel: CompanyIntel | null,
  news: FullNewsReading | null,
) {
  const stops = share.lots.map((l) => l.stopLossPrice).filter((s): s is number => s !== null);
  const waiting = share.lots.filter((l) => !l.valuation.isLongTerm).map((l) => 366 - l.valuation.holdingDays);
  return {
    symbol: share.symbol,
    price: share.ltp,
    ...adviseHolding({
      ltp: share.ltp,
      units: share.totalUnits,
      netProfitLossPct: share.netProfitLossPct,
      breakEvenPrice: share.breakEvenPrice,
      targetPrice: share.nearestTargetPrice,
      stopLossPrice: stops.length ? Math.max(...stops) : null,
      daysToLongTerm: waiting.length ? Math.min(...waiting) : null,
      portfolioWeightPct: share.portfolioWeightPct,
      signal,
      news,
      fundamentals: intel?.fundamentals ?? null,
    }),
    signal,
    fundamentals: intel?.fundamentals ?? null,
    news,
  };
}

/** Reads recent news with the user's Gemini key; explains the problem in words when it cannot. */
async function readNewsForUser(
  user: { geminiApiKey: string | null } | null,
  intel: CompanyIntel,
  companyName: string,
): Promise<{ news: FullNewsReading | null; newsProblem: string | null }> {
  if (!intel.sources.includes('ShareSansar')) {
    return { news: null, newsProblem: 'The news website could not be reached.' };
  }
  try {
    const apiKey = user?.geminiApiKey || env.defaultGeminiApiKey;
    if (!apiKey && !hasBackupAi()) {
      const news = await getSavedReading(intel);
      return { news, newsProblem: news ? null : 'Add your Gemini API key in Settings so the news can be read.' };
    }
    const { reading, pending } = await readNewsWithin(NEWS_WAIT_MS, { intel, companyName, apiKey });
    return {
      news: reading,
      newsProblem: pending ? 'The news is still being read. Check again in about a minute.' : null,
    };
  } catch (err) {
    log.warn('News reading failed', { symbol: intel.symbol, error: err as Error });
    return { news: null, newsProblem: (err as Error).message };
  }
}

/** Percentage of shares above their 50-day average on the latest signal day. */
async function marketStrength(): Promise<number | null> {
  const latest = await prisma.shareSignal.aggregate({ _max: { date: true } });
  if (!latest._max.date) return null;
  const rows = await prisma.shareSignal.findMany({
    where: { date: latest._max.date },
    select: { close: true, details: true },
  });
  const above = rows.filter(
    (r) => r.close > (r.details as unknown as { metrics: { sma50: number } }).metrics.sma50,
  ).length;
  return (above / rows.length) * 100;
}

/** Should I buy this share? Works for any listed share, owned or not. */
router.get(
  '/buy/:symbol',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const symbol = String(req.params.symbol).toUpperCase();
    const quote = await getQuoteForSymbol(symbol);
    if (!quote) {
      res.status(404).json({ error: `No market price was found for ${symbol}` });
      return;
    }
    const [intel, user, signals, marketStrengthPct, owned] = await Promise.all([
      getCompanyIntel(symbol, false),
      prisma.user.findUnique({ where: { id: userId } }),
      latestSignals([symbol]),
      marketStrength(),
      prisma.holdingLot.aggregate({ where: { userId, symbol }, _sum: { units: true } }),
    ]);
    const { news, newsProblem } = await readNewsForUser(user, intel, quote.companyName);
    const signal = signals.get(symbol) ?? null;
    res.json({
      symbol,
      companyName: quote.companyName,
      quote,
      ownedUnits: owned._sum.units ?? 0,
      ...adviseBuying({
        price: quote.ltp,
        signal,
        news,
        fundamentals: intel.fundamentals,
        marketStrengthPct,
      }),
      signal,
      fundamentals: intel.fundamentals,
      dividends: intel.dividends.slice(0, 3),
      news,
      newsProblem,
      asOf: new Date().toISOString(),
    });
  }),
);

/** Quick verdicts for every share, using news that has already been read. */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { shares } = await buildUserPortfolioSnapshot(req.user!.userId, false);
    const priced = shares.filter((s) => s.quote);
    const signals = await latestSignals(priced.map((s) => s.symbol));
    const saved = await prisma.marketMetaCache.findMany({
      where: { key: { in: priced.map((s) => `intel2:${s.symbol}`) } },
    });
    const intelBySymbol = new Map(saved.map((r) => [r.key.slice(7), r.payload as unknown as CompanyIntel]));
    const items = await Promise.all(
      priced.map(async (share) => {
        const intel = intelBySymbol.get(share.symbol) ?? null;
        const news = intel ? await getSavedReading(intel) : null;
        const { symbol, action, confidence, headline } = buildAdvice(
          share,
          signals.get(share.symbol) ?? null,
          intel,
          news,
        );
        return { symbol, action, confidence, headline, newsRead: news !== null };
      }),
    );
    res.json({ items });
  }),
);

/** Full verdict for one owned share. Reads recent news when it has changed. */
router.get(
  '/:symbol',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const symbol = String(req.params.symbol).toUpperCase();
    const [snapshot, intel, user, signals] = await Promise.all([
      buildUserPortfolioSnapshot(userId, false),
      getCompanyIntel(symbol, false),
      prisma.user.findUnique({ where: { id: userId } }),
      latestSignals([symbol]),
    ]);
    const share = snapshot.shares.find((s) => s.symbol === symbol);
    if (!share) {
      res.status(404).json({ error: `You do not currently hold ${symbol}` });
      return;
    }
    if (!share.quote) {
      res.status(503).json({ error: `No market price is available for ${symbol} right now. Please try again later.` });
      return;
    }

    const { news, newsProblem } = await readNewsForUser(user, intel, share.companyName);
    const advice = buildAdvice(share, signals.get(symbol) ?? null, intel, news);
    const nepalDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date());
    const date = new Date(`${nepalDay}T00:00:00Z`);
    const data = {
      action: advice.action,
      confidence: advice.confidence,
      price: advice.price,
      details: { ...advice } as unknown as object,
    };
    await prisma.adviceRecord.upsert({
      where: { userId_symbol_date: { userId, symbol, date } },
      create: { userId, symbol, date, ...data },
      update: data,
    });
    res.json({ ...advice, newsProblem, asOf: new Date().toISOString() });
  }),
);

export default router;
