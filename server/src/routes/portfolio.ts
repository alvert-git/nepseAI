import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import { refreshLiveQuotes, type NepseQuote } from '../services/nepseDataService';
import {
  evaluateHolding,
  round2,
  type AcquisitionType,
  type TaxConfig,
} from '../services/nepseTaxes';
import { allocateSale } from '../services/saleAllocator';
import { asyncHandler } from '../utils/asyncHandler';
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
  acquisitionType: z.enum(['MARKET', 'IPO', 'RIGHT', 'BONUS']).optional(),
  purchaseDate: z.string().optional(),
  targetSellPrice: z.number().positive(),
  stopLossPrice: z.number().positive().nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
  alertEnabled: z.boolean().optional(),
});

const updateLotSchema = createLotSchema.partial();

type TaxSettings = {
  shortTermCgtRate: number;
  longTermCgtRate: number;
  isInstitutional: boolean;
  dpCharge: number;
};

function toTaxConfig(user: TaxSettings | null): TaxConfig {
  return {
    shortTermCgtRate: user?.shortTermCgtRate ?? 0.05,
    longTermCgtRate: user?.longTermCgtRate ?? 0.0375,
    isInstitutional: user?.isInstitutional ?? false,
    dpCharge: user?.dpCharge ?? 25,
  };
}

export async function buildUserPortfolioSnapshot(userId: string, forceRefresh = false) {
  const [user, lots, market, sales, dividends] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.holdingLot.findMany({
      where: { userId },
      orderBy: [{ symbol: 'asc' }, { purchaseDate: 'asc' }],
    }),
    refreshLiveQuotes(forceRefresh),
    prisma.shareSale.aggregate({ where: { userId }, _sum: { netProfit: true } }),
    prisma.cashDividend.aggregate({ where: { userId }, _sum: { amount: true } }),
  ]);
  const realisedProfit = round2(sales._sum.netProfit ?? 0);
  const dividendsReceived = round2(dividends._sum.amount ?? 0);

  const taxConfig = toTaxConfig(user);

  const evaluatedLots = lots.map((lot) => {
    const quote: NepseQuote | undefined = market.quotes.get(lot.symbol.toUpperCase());
    const currentPrice = quote?.ltp ?? lot.buyPrice;
    const previousClose = quote?.previousClose ?? currentPrice;

    const acquisitionType = lot.acquisitionType as AcquisitionType;
    const valuation = evaluateHolding({
      acquisitionType,
      units: lot.units,
      buyPrice: lot.buyPrice,
      currentPrice,
      previousClose,
      purchaseDate: lot.purchaseDate,
      taxConfig,
    });

    const targetValuation = evaluateHolding({
      acquisitionType,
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
      acquisitionType,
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

  const portfolioValue = evaluatedLots.reduce((sum, l) => sum + l.valuation.sellGross, 0);

  const shares = Array.from(bySymbolMap.entries()).map(([symbol, symbolLots]) => {
    const first = symbolLots[0];
    const totalUnits = symbolLots.reduce((sum, l) => sum + l.units, 0);
    const totalInvested = round2(
      symbolLots.reduce((sum, l) => sum + l.valuation.totalCostBasis, 0),
    );
    const weightedAvgBuy =
      totalUnits > 0
        ? round2(symbolLots.reduce((sum, l) => sum + l.valuation.buyGross, 0) / totalUnits)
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
      breakEvenPrice: round2(
        symbolLots.reduce((sum, l) => sum + l.valuation.breakEvenSellPrice * l.units, 0) / totalUnits,
      ),
      portfolioWeightPct: portfolioValue > 0 ? round2((currentValueGross / portfolioValue) * 100) : 0,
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
      realisedProfit,
      dividendsReceived,
      totalReturn: round2(totalNetProfitLoss + realisedProfit + dividendsReceived),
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
      acquisitionType: parsed.data.acquisitionType ?? 'MARKET',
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
  if (parsed.data.acquisitionType !== undefined) data.acquisitionType = parsed.data.acquisitionType;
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

const pastDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the date format YYYY-MM-DD')
  .refine((d) => {
    const time = Date.parse(`${d}T00:00:00Z`);
    // Nepal is ahead of UTC, so its "today" can be tomorrow in UTC.
    return new Date(time || 0).toISOString().startsWith(d) && time <= Date.now() + 6 * 3_600_000;
  }, 'Enter a real date that is not in the future');

const saleSchema = z.object({
  symbol: z.string().min(1).max(20),
  units: z.number().int().positive(),
  sellPrice: z.number().positive(),
  soldAt: pastDate,
  netReceived: z.number().positive().nullable().optional(),
});

const dividendSchema = z.object({
  symbol: z.string().min(1).max(20),
  amount: z.number().positive(),
  receivedAt: pastDate,
});

const firstIssue = (error: z.ZodError) => error.issues[0]?.message || 'Invalid details';

class ConflictError extends Error {}

type SavedLot = Prisma.HoldingLotUncheckedCreateInput & { id: string };

router.post(
  '/sales',
  asyncHandler(async (req, res) => {
    const parsed = saleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: firstIssue(parsed.error) });
      return;
    }
    const userId = req.user!.userId;
    const { units, sellPrice } = parsed.data;
    const symbol = parsed.data.symbol.trim().toUpperCase();
    const soldAt = new Date(`${parsed.data.soldAt}T00:00:00Z`);
    const [user, lots] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId } }),
      prisma.holdingLot.findMany({ where: { userId, symbol } }),
    ]);
    const result = allocateSale({
      lots: lots.map((l) => ({ ...l, acquisitionType: l.acquisitionType as AcquisitionType })),
      units,
      sellPrice,
      soldAt,
      taxConfig: toTaxConfig(user),
      actualReceived: parsed.data.netReceived,
    });
    if (!result) {
      res.status(400).json({ error: `You did not hold ${units} units of ${symbol} on that date` });
      return;
    }

    const { used, ...amounts } = result;
    try {
      const sale = await prisma.$transaction(async (tx) => {
        for (const u of used) {
          // Matching the unit count stops a double tap from selling the same shares twice.
          const where = { id: u.lotId, userId, units: u.lotUnits };
          const changed =
            u.units === u.lotUnits
              ? await tx.holdingLot.deleteMany({ where })
              : await tx.holdingLot.updateMany({ where, data: { units: u.lotUnits - u.units } });
          if (changed.count !== 1) throw new ConflictError();
        }
        return tx.shareSale.create({
          data: {
            userId,
            symbol,
            units,
            sellPrice,
            soldAt,
            ...amounts,
            lots: used.map((u) => ({
              units: u.units,
              lot: lots.find((l) => l.id === u.lotId)!,
            })) as unknown as Prisma.InputJsonValue,
          },
        });
      });
      log.info('Sale recorded', { userId, symbol, units });
      res.status(201).json({ sale });
    } catch (err) {
      if (!(err instanceof ConflictError)) throw err;
      res.status(409).json({ error: 'Your holding changed while saving. Please refresh and try again.' });
    }
  }),
);

/** Removes a sale entered by mistake and puts the shares back. */
router.delete(
  '/sales/:id',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const sale = await prisma.shareSale.findFirst({ where: { id: String(req.params.id), userId } });
    if (!sale) {
      res.status(404).json({ error: 'Sale not found' });
      return;
    }
    try {
      await prisma.$transaction(async (tx) => {
        const removed = await tx.shareSale.deleteMany({ where: { id: sale.id, userId } });
        if (removed.count !== 1) throw new ConflictError();
        for (const { units, lot } of sale.lots as unknown as Array<{ units: number; lot: SavedLot }>) {
          const added = await tx.holdingLot.updateMany({
            where: { id: lot.id, userId },
            data: { units: { increment: units } },
          });
          if (added.count === 0) await tx.holdingLot.create({ data: { ...lot, userId, units } });
        }
      });
      res.json({ deleted: true, id: sale.id });
    } catch (err) {
      if (!(err instanceof ConflictError)) throw err;
      res.status(409).json({ error: 'This sale was already removed.' });
    }
  }),
);

router.post(
  '/dividends',
  asyncHandler(async (req, res) => {
    const parsed = dividendSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: firstIssue(parsed.error) });
      return;
    }
    const dividend = await prisma.cashDividend.create({
      data: {
        userId: req.user!.userId,
        symbol: parsed.data.symbol.trim().toUpperCase(),
        amount: parsed.data.amount,
        receivedAt: new Date(`${parsed.data.receivedAt}T00:00:00Z`),
      },
    });
    res.status(201).json({ dividend });
  }),
);

router.delete(
  '/dividends/:id',
  asyncHandler(async (req, res) => {
    const removed = await prisma.cashDividend.deleteMany({
      where: { id: String(req.params.id), userId: req.user!.userId },
    });
    if (removed.count === 0) {
      res.status(404).json({ error: 'Dividend not found' });
      return;
    }
    res.json({ deleted: true });
  }),
);

router.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const [sales, dividends] = await Promise.all([
      prisma.shareSale.findMany({ where: { userId }, orderBy: { soldAt: 'desc' }, omit: { lots: true } }),
      prisma.cashDividend.findMany({ where: { userId }, orderBy: { receivedAt: 'desc' } }),
    ]);
    res.json({ sales, dividends });
  }),
);

export default router;
