import { Router } from 'express';
import { prisma } from '../db/prisma';
import { env } from '../config/env';
import { requireAuth } from '../middleware/auth';
import { adviseHolding, type AdvisorSignal } from '../services/holdingAdvisor';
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
async function latestSignals(symbols: string[]): Promise<Map<string, AdvisorSignal>> {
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
        ...(row.details as unknown as Pick<AdvisorSignal, 'stopLoss' | 'sellZone' | 'reasons'>),
        action: row.action as AdvisorSignal['action'],
        asOf: row.date.toISOString().slice(0, 10),
        liquid: row.liquid,
      },
    ]),
  );
}

function buildAdvice(
  share: Share,
  signal: AdvisorSignal | null,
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

    let news: FullNewsReading | null = null;
    let newsProblem: string | null = null;
    const apiKey = user?.geminiApiKey || env.defaultGeminiApiKey;
    try {
      if (!intel.sources.includes('ShareSansar')) newsProblem = 'The news website could not be reached.';
      else if (apiKey) {
        const result = await readNewsWithin(NEWS_WAIT_MS, {
          intel,
          companyName: share.companyName,
          apiKey,
        });
        news = result.reading;
        if (result.pending) newsProblem = 'The news is still being read. Check again in about a minute.';
      } else {
        news = await getSavedReading(intel);
        if (!news) newsProblem = 'Add your Gemini API key in Settings so the news can be read.';
      }
    } catch (err) {
      newsProblem = (err as Error).message;
    }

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
