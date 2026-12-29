export interface BrokerSlab {
  maxAmount: number;
  rate: number;
  flatMinimum?: number;
}

/**
 * Current NEPSE Equity Broker Commission slabs (applied flat to total transaction amount).
 * - Up to Rs. 2,500: Rs. 10 flat minimum
 * - Rs. 2,501 – Rs. 50,000: 0.36%
 * - Rs. 50,001 – Rs. 5,00,000: 0.33%
 * - Rs. 5,00,001 – Rs. 20,00,000: 0.31%
 * - Rs. 20,00,001 – Rs. 1,00,00,000: 0.27%
 * - Above Rs. 1,00,00,000: 0.24%
 */
export const NEPSE_BROKER_SLABS: BrokerSlab[] = [
  { maxAmount: 2_500, rate: 0, flatMinimum: 10 },
  { maxAmount: 50_000, rate: 0.0036 },
  { maxAmount: 500_000, rate: 0.0033 },
  { maxAmount: 2_000_000, rate: 0.0031 },
  { maxAmount: 10_000_000, rate: 0.0027 },
  { maxAmount: Number.POSITIVE_INFINITY, rate: 0.0024 },
];

export const SEBON_FEE_RATE = 0.00015; // 0.015%
export const DEFAULT_DP_CHARGE = 25; // Rs. 25 per scrip per transaction

export interface TaxConfig {
  shortTermCgtRate?: number; // Default 0.05 (5% under FY 2083/84; user can toggle 0.075 if preferred)
  longTermCgtRate?: number; // Default 0.0375 (3.75% under FY 2083/84; user can toggle 0.05 if preferred)
  dpCharge?: number;
  isInstitutional?: boolean;
}

export interface TransactionFees {
  grossAmount: number;
  brokerCommission: number;
  sebonFee: number;
  dpCharge: number;
  totalCharges: number;
}

export interface HoldingValuation {
  units: number;
  buyPrice: number;
  currentPrice: number;
  previousClose: number;
  holdingDays: number;
  isLongTerm: boolean;
  cgtRate: number;
  buyGross: number;
  buyFees: TransactionFees;
  totalCostBasis: number; // WACC basis including buy fees
  effectiveBuyPerShare: number;
  sellGross: number;
  sellFeesBeforeCgt: TransactionFees;
  capitalGain: number;
  cgtAmount: number;
  netReceivable: number;
  netProfitLoss: number;
  netProfitLossPct: number;
  grossProfitLoss: number;
  grossProfitLossPct: number;
  todaysProfitLoss: number;
  todaysProfitLossPct: number;
  breakEvenSellPrice: number;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateBrokerCommission(amount: number): number {
  if (amount <= 0) return 0;
  for (const slab of NEPSE_BROKER_SLABS) {
    if (amount <= slab.maxAmount) {
      if (slab.flatMinimum !== undefined) {
        return slab.flatMinimum;
      }
      return round2(Math.max(10, amount * slab.rate));
    }
  }
  return round2(amount * 0.0024);
}

export function calculateTransactionFees(
  amount: number,
  dpCharge: number = DEFAULT_DP_CHARGE,
): TransactionFees {
  if (amount <= 0) {
    return {
      grossAmount: 0,
      brokerCommission: 0,
      sebonFee: 0,
      dpCharge: 0,
      totalCharges: 0,
    };
  }
  const brokerCommission = calculateBrokerCommission(amount);
  const sebonFee = round2(amount * SEBON_FEE_RATE);
  const totalCharges = round2(brokerCommission + sebonFee + dpCharge);
  return {
    grossAmount: round2(amount),
    brokerCommission,
    sebonFee,
    dpCharge: round2(dpCharge),
    totalCharges,
  };
}

export function computeHoldingDays(purchaseDate: Date | string, asOf: Date = new Date()): number {
  const boughtAt = typeof purchaseDate === 'string' ? new Date(purchaseDate) : purchaseDate;
  if (Number.isNaN(boughtAt.getTime())) return 0;
  const diffMs = asOf.getTime() - boughtAt.getTime();
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

export function resolveCgtRate(holdingDays: number, config: TaxConfig = {}): {
  cgtRate: number;
  isLongTerm: boolean;
} {
  if (config.isInstitutional) {
    return { cgtRate: 0.1, isLongTerm: holdingDays > 365 };
  }
  const isLongTerm = holdingDays > 365;
  const shortRate = config.shortTermCgtRate ?? 0.05;
  const longRate = config.longTermCgtRate ?? 0.0375;
  return {
    cgtRate: isLongTerm ? longRate : shortRate,
    isLongTerm,
  };
}

/** BONUS shares cost nothing, but tax treats their face value (entered as buyPrice) as the cost. */
export type AcquisitionType = 'MARKET' | 'IPO' | 'RIGHT' | 'BONUS';

const NO_FEES: TransactionFees = {
  grossAmount: 0,
  brokerCommission: 0,
  sebonFee: 0,
  dpCharge: 0,
  totalCharges: 0,
};

/**
 * Calculates full NEPSE-accurate P&L including buy & sell broker commissions,
 * SEBON 0.015% regulatory fees, Rs. 25 DP fees, and holding-period CGT.
 */
export function evaluateHolding(params: {
  units: number;
  buyPrice: number;
  currentPrice: number;
  previousClose?: number;
  purchaseDate?: Date | string;
  taxConfig?: TaxConfig;
  asOf?: Date;
  acquisitionType?: AcquisitionType;
}): HoldingValuation {
  const {
    units,
    buyPrice,
    currentPrice,
    previousClose = currentPrice,
    purchaseDate = new Date(),
    taxConfig = {},
    asOf = new Date(),
    acquisitionType = 'MARKET',
  } = params;

  const dp = taxConfig.dpCharge ?? DEFAULT_DP_CHARGE;
  const holdingDays = computeHoldingDays(purchaseDate, asOf);
  const { cgtRate, isLongTerm } = resolveCgtRate(holdingDays, taxConfig);

  const taxCost = round2(units * buyPrice);
  const buyGross = acquisitionType === 'BONUS' ? 0 : taxCost;
  // IPO, right and bonus shares are allotted directly, without a broker.
  const buyFees =
    acquisitionType === 'MARKET' ? calculateTransactionFees(buyGross, dp) : { ...NO_FEES, grossAmount: buyGross };
  const totalCostBasis = round2(buyGross + buyFees.totalCharges);
  const effectiveBuyPerShare = units > 0 ? round2(totalCostBasis / units) : 0;

  const sellGross = round2(units * currentPrice);
  const sellFeesBeforeCgt = calculateTransactionFees(sellGross, dp);
  const netBeforeCgt = round2(sellGross - sellFeesBeforeCgt.totalCharges);

  const capitalGain = round2(netBeforeCgt - taxCost - buyFees.totalCharges);
  const cgtAmount = capitalGain > 0 ? round2(capitalGain * cgtRate) : 0;
  const netReceivable = round2(netBeforeCgt - cgtAmount);
  const netProfitLoss = round2(netReceivable - totalCostBasis);
  const netProfitLossPct =
    totalCostBasis > 0 ? round2((netProfitLoss / totalCostBasis) * 100) : 0;

  const grossProfitLoss = round2(sellGross - buyGross);
  const grossProfitLossPct = buyGross > 0 ? round2((grossProfitLoss / buyGross) * 100) : 0;

  const todaysProfitLoss = round2((currentPrice - previousClose) * units);
  const prevValue = previousClose * units;
  const todaysProfitLossPct =
    prevValue > 0 ? round2((todaysProfitLoss / prevValue) * 100) : 0;

  // Approximate break-even sell price per share so netProfitLoss >= 0
  const breakEvenSellPrice =
    units > 0
      ? round2((totalCostBasis + dp + 10) / (units * (1 - 0.0036 - SEBON_FEE_RATE)))
      : 0;

  return {
    units,
    buyPrice: round2(buyPrice),
    currentPrice: round2(currentPrice),
    previousClose: round2(previousClose),
    holdingDays,
    isLongTerm,
    cgtRate,
    buyGross,
    buyFees,
    totalCostBasis,
    effectiveBuyPerShare,
    sellGross,
    sellFeesBeforeCgt,
    capitalGain,
    cgtAmount,
    netReceivable,
    netProfitLoss,
    netProfitLossPct,
    grossProfitLoss,
    grossProfitLossPct,
    todaysProfitLoss,
    todaysProfitLossPct,
    breakEvenSellPrice,
  };
}
