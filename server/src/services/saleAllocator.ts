import {
  calculateTransactionFees,
  computeHoldingDays,
  evaluateHolding,
  resolveCgtRate,
  round2,
  type AcquisitionType,
  type TaxConfig,
} from './nepseTaxes';

export interface SellableLot {
  id: string;
  units: number;
  buyPrice: number;
  purchaseDate: Date;
  acquisitionType: AcquisitionType;
}

export interface SaleResult {
  used: Array<{ lotId: string; units: number; lotUnits: number }>;
  costBasis: number;
  fees: number;
  cgt: number;
  netReceived: number;
  netProfit: number;
}

const day = (date: Date) => date.toISOString().slice(0, 10);

/** Works out one sale, taking the oldest shares first. Returns null when too few shares were held on that date. */
export function allocateSale(params: {
  lots: SellableLot[];
  units: number;
  sellPrice: number;
  soldAt: Date;
  taxConfig: TaxConfig;
  /** Amount the broker really paid, when the user knows it; replaces the estimate. */
  actualReceived?: number | null;
}): SaleResult | null {
  const { units, sellPrice, soldAt, taxConfig } = params;
  const eligible = params.lots
    .filter((lot) => day(lot.purchaseDate) <= day(soldAt))
    .sort((a, b) => a.purchaseDate.getTime() - b.purchaseDate.getTime());

  // One sale is one transaction, so its fees are charged once and shared between the lots.
  const fees = calculateTransactionFees(round2(units * sellPrice), taxConfig.dpCharge).totalCharges;
  const used: SaleResult['used'] = [];
  let left = units;
  let costBasis = 0;
  const gainByRate = new Map<number, number>();
  for (const lot of eligible) {
    if (left === 0) break;
    const take = Math.min(left, lot.units);
    const share = take / lot.units;
    const value = evaluateHolding({ ...lot, currentPrice: sellPrice, taxConfig, asOf: soldAt });
    const taxCost = (lot.units * lot.buyPrice + value.buyFees.totalCharges) * share;
    const { cgtRate } = resolveCgtRate(computeHoldingDays(lot.purchaseDate, soldAt), taxConfig);
    const gain = take * sellPrice - fees * (take / units) - taxCost;
    gainByRate.set(cgtRate, (gainByRate.get(cgtRate) ?? 0) + gain);
    costBasis += value.totalCostBasis * share;
    used.push({ lotId: lot.id, units: take, lotUnits: lot.units });
    left -= take;
  }
  if (left > 0) return null;

  const cgt = round2([...gainByRate].reduce((sum, [rate, gain]) => sum + Math.max(0, gain) * rate, 0));
  const netReceived = round2(params.actualReceived ?? units * sellPrice - fees - cgt);
  return {
    used,
    costBasis: round2(costBasis),
    fees: round2(fees),
    cgt,
    netReceived,
    netProfit: round2(netReceived - costBasis),
  };
}
