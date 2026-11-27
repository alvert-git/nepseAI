import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import { refreshLiveQuotes, type NepseQuote } from '../services/nepseDataService';
import { evaluateHolding, round2, type TaxConfig } from '../services/nepseTaxes';
import { createLogger } from '../utils/logger';

const router = Router();
const log = createLogger('portfolio-route');
router.use(requireAuth);

const createLotSchema = z.object({
  symbol: z.string().min(1).max(20),
  companyName: z.string().max(160).optional(),
  sector: z.string().max(80).optional(),
  units: z.number().int().positive(),
  buyPrice: z.number().positive(),
  purchaseDate: z.string().optional(),
  targetSellPrice: z.number().positive(),
  stopLossPrice: z.number().positive().nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
  alertEnabled: z.boolean().optional(),
});

const updateLotSchema = createLotSchema.partial();

export async function buildUserPortfolioSnapshot(userId: string, forceRefresh = false) {
  const [user, lots, market] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.holdingLot.findMany({
      where: { userId },
      orderBy: [{ symbol: 'asc' }, { purchaseDate: 'asc' }],
    }),
    refreshLiveQuotes(forceRefresh),
  ]);

  const taxConfig: TaxConfig = {
    shortTermCgtRate: user?.shortTermCgtRate ?? 0.05,
    longTermCgtRate: user?.longTermCgtRate ?? 0.0375,
    isInstitutional: user?.isInstitutional ?? false,
    dpCharge: user?.dpCharge ?? 25,
  };

  const evaluatedLots = lots.map((lot) => {
    const quote: NepseQuote | undefined = market.quotes.get(lot.symbol.toUpperCase());
    const currentPrice = quote?.ltp ?? lot.buyPrice;
    const previousClose = quote?.previousClose ?? currentPrice;

    const valuation = evaluateHolding({
      units: lot.units,
      buyPrice: lot.buyPrice,
      currentPrice,
      previousClose,
      purchaseDate: lot.purchaseDate,
      taxConfig,
    });

    const targetValuation = evaluateHolding({
      units: lot.units,
      buyPrice: lot.buyPrice,
      currentPrice: lot.targetSellPrice,
      previousClose,
      purchaseDate: lot.purchaseDate,
      taxConfig,
    });

    const targetReached = quote ? quote.ltp >= lot.targetSellPrice : false;
    const pctToTarget =
      lot.targetSellPrice > 0
        ? round2(((currentPrice - lot.buyPrice) / Math.max(0.01, lot.targetSellPrice - lot.buyPrice)) * 100)
        : 0;

    return {
      id: lot.id,
      symbol: lot.symbol,
      companyName: quote?.companyName || lot.companyName || lot.symbol,
      sector: quote?.sector || lot.sector || null,
      units: lot.units,
      buyPrice: lot.buyPrice,
      purchaseDate: lot.purchaseDate.toISOString(),
      targetSellPrice: lot.targetSellPrice,
      stopLossPrice: lot.stopLossPrice,
      notes: lot.notes,
      alertEnabled: lot.alertEnabled,
      lastAlertedPrice: lot.lastAlertedPrice,
      lastAlertedAt: lot.lastAlertedAt?.toISOString() ?? null,
      quote: quote ?? null,
      valuation,
      targetValuation,
      targetReached,
      pctToTarget: Math.max(0, Math.min(100, pctToTarget)),
    };
  });

  // Aggregate by symbol for the main holdings list
  const bySymbolMap = new Map<string, typeof evaluatedLots>();
  for (const item of evaluatedLots) {
    const arr = bySymbolMap.get(item.symbol) ?? [];
    arr.push(item);
    bySymbolMap.set(item.symbol, arr);
  }

  const shares = Array.from(bySymbolMap.entries()).map(([symbol, symbolLots]) => {
    const first = symbolLots[0];
    const totalUnits = symbolLots.reduce((sum, l) => sum + l.units, 0);
    const totalInvested = round2(
      symbolLots.reduce((sum, l) => sum + l.valuation.totalCostBasis, 0),
    );
    const weightedAvgBuy =
      totalUnits > 0
        ? round2(symbolLots.reduce((sum, l) => sum + l.buyPrice * l.units, 0) / totalUnits)
        : 0;
    const currentValueGross = round2(
      symbolLots.reduce((sum, l) => sum + l.valuation.sellGross, 0),
    );
    const netReceivable = round2(
      symbolLots.reduce((sum, l) => sum + l.valuation.netReceivable, 0),
    );
    const netProfitLoss = round2(
      symbolLots.reduce((sum, l) => sum + l.valuation.netProfitLoss, 0),
    );
    const grossProfitLoss = round2(
      symbolLots.reduce((sum, l) => sum + l.valuation.grossProfitLoss, 0),
    );
    const todaysProfitLoss = round2(
      symbolLots.reduce((sum, l) => sum + l.valuation.todaysProfitLoss, 0),
    );
    const prevValue = symbolLots.reduce(
      (sum, l) => sum + l.valuation.previousClose * l.units,
      0,
    );
    const nearestTargetPrice = Math.min(...symbolLots.map((l) => l.targetSellPrice));
    const anyTargetReached = symbolLots.some((l) => l.targetReached);

    return {
      symbol,
      companyName: first.companyName,
      sector: first.sector,
      totalUnits,
      weightedAvgBuy,
      ltp: first.quote?.ltp ?? first.buyPrice,
      previousClose: first.quote?.previousClose ?? first.buyPrice,
      dayChangePct: first.quote?.percentChange ?? 0,
      nearestTargetPrice,
      anyTargetReached,
      totalInvested,
      currentValueGross,
      netReceivable,
      netProfitLoss,
      netProfitLossPct:
        totalInvested > 0 ? round2((netProfitLoss / totalInvested) * 100) : 0,
      grossProfitLoss,
      todaysProfitLoss,
      todaysProfitLossPct:
        prevValue > 0 ? round2((todaysProfitLoss / prevValue) * 100) : 0,
      quote: first.quote,
      lots: symbolLots,
    };
  });

  const totalInvested = round2(shares.reduce((s, sh) => s + sh.totalInvested, 0));
  const totalCurrentGross = round2(shares.reduce((s, sh) => s + sh.currentValueGross, 0));
  const totalNetReceivable = round2(shares.reduce((s, sh) => s + sh.netReceivable, 0));
  const totalNetProfitLoss = round2(shares.reduce((s, sh) => s + sh.netProfitLoss, 0));
  const totalGrossProfitLoss = round2(shares.reduce((s, sh) => s + sh.grossProfitLoss, 0));
  const totalTodaysProfitLoss = round2(shares.reduce((s, sh) => s + sh.todaysProfitLoss, 0));
  const totalPrevValue = shares.reduce((s, sh) => s + sh.previousClose * sh.totalUnits, 0);

  return {
    summary: {
      totalSharesCount: shares.length,
      totalLotsCount: evaluatedLots.length,
      totalInvested,
      totalCurrentGross,
      totalNetReceivable,
      totalNetProfitLoss,
      totalNetProfitLossPct:
        totalInvested > 0 ? round2((totalNetProfitLoss / totalInvested) * 100) : 0,
      totalGrossProfitLoss,
      totalTodaysProfitLoss,
      totalTodaysProfitLossPct:
        totalPrevValue > 0 ? round2((totalTodaysProfitLoss / totalPrevValue) * 100) : 0,
      targetsReachedCount: evaluatedLots.filter((l) => l.targetReached).length,
      taxConfig,
      marketSource: market.source,
      marketStale: market.stale,
      asOf: new Date().toISOString(),
    },
    shares,
  };
}

router.get('/', async (req: AuthenticatedRequest, res) => {
  const force = req.query.refresh === 'true';
  const snapshot = await buildUserPortfolioSnapshot(req.user!.userId, force);
  res.json(snapshot);
});

router.get('/share/:symbol', async (req: AuthenticatedRequest, res) => {
  const symbol = String(req.params.symbol).toUpperCase();
  const force = req.query.refresh === 'true';
  const snapshot = await buildUserPortfolioSnapshot(req.user!.userId, force);
  const share = snapshot.shares.find((s) => s.symbol === symbol);
  if (!share) {
    res.status(404).json({ error: `You do not currently hold ${symbol}` });
    return;
  }
  res.json({ share, taxConfig: snapshot.summary.taxConfig });
});

router.post('/lots', async (req: AuthenticatedRequest, res) => {
  const parsed = createLotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const symbol = parsed.data.symbol.trim().toUpperCase();
  const market = await refreshLiveQuotes(false);
  const quote = market.quotes.get(symbol);

  const lot = await prisma.holdingLot.create({
    data: {
      userId: req.user!.userId,
      symbol,
      companyName: parsed.data.companyName || quote?.companyName || symbol,
      sector: parsed.data.sector || quote?.sector || null,
      units: parsed.data.units,
      buyPrice: parsed.data.buyPrice,
      purchaseDate: parsed.data.purchaseDate ? new Date(parsed.data.purchaseDate) : new Date(),
      targetSellPrice: parsed.data.targetSellPrice,
      stopLossPrice: parsed.data.stopLossPrice ?? null,
      notes: parsed.data.notes ?? null,
      alertEnabled: parsed.data.alertEnabled ?? true,
    },
  });

  log.info('Holding lot created', {
    userId: req.user!.userId,
    lotId: lot.id,
    symbol: lot.symbol,
    units: lot.units,
    buyPrice: lot.buyPrice,
    targetSellPrice: lot.targetSellPrice,
  });
  res.status(201).json({ lot });
});

router.patch('/lots/:id', async (req: AuthenticatedRequest, res) => {
  const parsed = updateLotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const existing = await prisma.holdingLot.findFirst({
    where: { id: String(req.params.id), userId: req.user!.userId },
  });
  if (!existing) {
    res.status(404).json({ error: 'Holding lot not found' });
    return;
  }

  const data: Record<string, unknown> = {};
  if (parsed.data.symbol !== undefined) data.symbol = parsed.data.symbol.trim().toUpperCase();
  if (parsed.data.companyName !== undefined) data.companyName = parsed.data.companyName;
  if (parsed.data.sector !== undefined) data.sector = parsed.data.sector;
  if (parsed.data.units !== undefined) data.units = parsed.data.units;
  if (parsed.data.buyPrice !== undefined) data.buyPrice = parsed.data.buyPrice;
  if (parsed.data.purchaseDate !== undefined) {
    data.purchaseDate = new Date(parsed.data.purchaseDate);
  }
  if (parsed.data.targetSellPrice !== undefined) {
    data.targetSellPrice = parsed.data.targetSellPrice;
    // Reset lastAlertedPrice when user sets a new target so new alerts can fire
    data.lastAlertedPrice = null;
    data.lastAlertedAt = null;
  }
  if (parsed.data.stopLossPrice !== undefined) data.stopLossPrice = parsed.data.stopLossPrice;
  if (parsed.data.notes !== undefined) data.notes = parsed.data.notes;
  if (parsed.data.alertEnabled !== undefined) data.alertEnabled = parsed.data.alertEnabled;

  const updated = await prisma.holdingLot.update({
    where: { id: existing.id },
    data,
  });

  log.info('Holding lot updated', {
    userId: req.user!.userId,
    lotId: updated.id,
    symbol: updated.symbol,
    updatedFields: Object.keys(data),
  });
  res.json({ lot: updated });
});

router.delete('/lots/:id', async (req: AuthenticatedRequest, res) => {
  const existing = await prisma.holdingLot.findFirst({
    where: { id: String(req.params.id), userId: req.user!.userId },
  });
  if (!existing) {
    res.status(404).json({ error: 'Holding lot not found' });
    return;
  }

  await prisma.holdingLot.delete({ where: { id: existing.id } });
  log.info('Holding lot deleted', {
    userId: req.user!.userId,
    lotId: existing.id,
    symbol: existing.symbol,
  });
  res.json({ deleted: true, id: existing.id });
});

export default router;
