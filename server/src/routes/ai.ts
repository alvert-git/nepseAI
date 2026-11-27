import { Router } from 'express';
import { prisma } from '../db/prisma';
import { env } from '../config/env';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import { buildUserPortfolioSnapshot } from './portfolio';
import { getMarketOverview } from '../services/nepseDataService';
import { getCompanyIntel } from '../services/nepseNewsService';
import {
  analyzePortfolioWithGemini,
  analyzeShareWithGemini,
} from '../services/geminiService';
import { createLogger } from '../utils/logger';

const router = Router();
const log = createLogger('ai-route');
router.use(requireAuth);

async function resolveUserGeminiConfig(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  const apiKey = user?.geminiApiKey || env.defaultGeminiApiKey;
  const model = user?.geminiModel || env.defaultGeminiModel;
  return { apiKey, model };
}

router.post('/share/:symbol', async (req: AuthenticatedRequest, res) => {
  const symbol = String(req.params.symbol).toUpperCase();
  const { apiKey, model } = await resolveUserGeminiConfig(req.user!.userId);

  if (!apiKey) {
    res.status(400).json({
      error:
        'No Gemini API key configured. Add your free Google AI Studio key in Settings or server .env.',
    });
    return;
  }

  const [snapshot, intel] = await Promise.all([
    buildUserPortfolioSnapshot(req.user!.userId, false),
    getCompanyIntel(symbol, false),
  ]);

  const share = snapshot.shares.find((s) => s.symbol === symbol);
  if (!share) {
    res.status(404).json({ error: `Share ${symbol} not found in your portfolio` });
    return;
  }

  try {
    log.info('Running share AI analysis', { userId: req.user!.userId, symbol, model });
    const analysis = await analyzeShareWithGemini({
      apiKey,
      preferredModel: model,
      symbol,
      shareSnapshot: share,
      quote: share.quote,
      intel,
    });
    log.info('Share AI analysis completed', {
      userId: req.user!.userId,
      symbol,
      action: analysis.action,
      modelUsed: analysis.modelUsed,
    });
    res.json(analysis);
  } catch (err) {
    log.error('Share AI analysis failed', { userId: req.user!.userId, symbol, error: err as Error });
    res.status(502).json({ error: (err as Error).message });
  }
});

router.post('/portfolio', async (req: AuthenticatedRequest, res) => {
  const { apiKey, model } = await resolveUserGeminiConfig(req.user!.userId);

  if (!apiKey) {
    res.status(400).json({
      error:
        'No Gemini API key configured. Add your free Google AI Studio key in Settings or server .env.',
    });
    return;
  }

  const [snapshot, marketOverview] = await Promise.all([
    buildUserPortfolioSnapshot(req.user!.userId, false),
    getMarketOverview(false),
  ]);

  const compactShares = snapshot.shares.map((s) => ({
    symbol: s.symbol,
    sector: s.sector,
    totalUnits: s.totalUnits,
    weightedAvgBuy: s.weightedAvgBuy,
    ltp: s.ltp,
    dayChangePct: s.dayChangePct,
    nearestTargetPrice: s.nearestTargetPrice,
    netProfitLoss: s.netProfitLoss,
    netProfitLossPct: s.netProfitLossPct,
    todaysProfitLoss: s.todaysProfitLoss,
    anyTargetReached: s.anyTargetReached,
    holdingDaysRange: {
      min: Math.min(...s.lots.map((l) => l.valuation.holdingDays)),
      max: Math.max(...s.lots.map((l) => l.valuation.holdingDays)),
    },
  }));

  try {
    log.info('Running portfolio AI strategy', {
      userId: req.user!.userId,
      sharesCount: compactShares.length,
      model,
    });
    const strategy = await analyzePortfolioWithGemini({
      apiKey,
      preferredModel: model,
      portfolioSummary: snapshot.summary,
      shares: compactShares,
      marketOverview,
    });
    log.info('Portfolio AI strategy completed', {
      userId: req.user!.userId,
      marketMood: strategy.marketMood,
      modelUsed: strategy.modelUsed,
    });
    res.json(strategy);
  } catch (err) {
    log.error('Portfolio AI strategy failed', { userId: req.user!.userId, error: err as Error });
    res.status(502).json({ error: (err as Error).message });
  }
});

export default router;
