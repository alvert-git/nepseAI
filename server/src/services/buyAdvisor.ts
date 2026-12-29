import type { Confidence, NewsReading } from './holdingAdvisor';
import type { CompanyFundamentals } from './nepseNewsService';
import type { PriceZone, SignalAction } from './signalEngine';

/** Rules for buying a share (weeks to months). Pure: no network, no database, no AI. */
export type BuyAction = 'BUY' | 'WAIT' | 'AVOID';

export interface BuySignal {
  action: SignalAction;
  asOf: string;
  liquid: boolean;
  buyZone: PriceZone;
  sellZone: PriceZone;
  stopLoss: number;
  reasons: string[];
}

export interface BuyInput {
  price: number;
  signal: BuySignal | null;
  news: NewsReading | null;
  fundamentals: CompanyFundamentals | null;
  /** Percentage of all shares trading above their 50-day average. */
  marketStrengthPct: number | null;
}

export interface BuyAdvice {
  action: BuyAction;
  confidence: Confidence;
  headline: string;
  reasonsToBuy: string[];
  reasonsNotToBuy: string[];
  notes: string[];
  plan: {
    buyLow: number;
    buyHigh: number;
    sellLow: number;
    sellHigh: number;
    stopLoss: number;
    /** From the entry price: today's price for BUY, otherwise the top of the buy range. */
    possibleGainPct: number;
    possibleLossPct: number;
  } | null;
}

export const EXPENSIVE_PE = 40;
const WEAK_MARKET_PCT = 50;

const round1 = (n: number) => Math.round(n * 10) / 10;
const rs = (n: number) => `Rs. ${n.toFixed(2)}`;

export function adviseBuying(input: BuyInput): BuyAdvice {
  const { price, signal, news, fundamentals, marketStrengthPct } = input;
  const strong = signal?.action === 'BUY' || signal?.action === 'STRONG_BUY';
  const weak = signal?.action === 'SELL' || signal?.action === 'STRONG_SELL';
  const losingMoney = fundamentals?.eps != null && fundamentals.eps < 0;
  const badNews = news?.seriousBadNews || news?.mood === 'BAD';
  const belowStop = !!signal && price <= signal.stopLoss;
  const aboveZone = !!signal && price > signal.buyZone.high * 1.01;

  const gainAt = (entry: number) => (signal!.sellZone.low / entry - 1) * 100;
  const lossAt = (entry: number) => (1 - signal!.stopLoss / entry) * 100;

  let action: BuyAction = 'WAIT';
  let headline: string;
  if (news?.seriousBadNews) {
    action = 'AVOID';
    headline = 'There is serious bad news about this company.';
  } else if (!signal) {
    headline = 'There is not enough recent price history to judge this share.';
  } else if (signal.action === 'STRONG_SELL' || (weak && losingMoney)) {
    action = 'AVOID';
    headline = losingMoney
      ? 'The price trend is weak and the company is making a loss.'
      : 'The price trend is very weak. It may keep falling.';
  } else if (belowStop) {
    headline = 'The price has just fallen sharply. Wait until it settles.';
  } else if (!strong) {
    headline = 'The price trend is not strong enough yet.';
  } else if (losingMoney) {
    headline = 'The price trend is good, but the company is making a loss.';
  } else if (badNews) {
    headline = 'The price trend is good, but recent news is negative.';
  } else if (!signal.liquid) {
    headline = 'The price trend is good, but few shares trade, so selling later may be hard.';
  } else if (aboveZone) {
    headline = `The trend is good, but the price has already run up. Wait for about ${rs(signal.buyZone.high)} or lower.`;
  } else if (gainAt(price) < lossAt(price)) {
    headline = 'The trend is good, but the possible gain is smaller than the possible loss at this price.';
  } else if (!news) {
    headline = 'The price looks good, but the news has not been read yet. Check again before buying.';
  } else {
    action = 'BUY';
    headline = 'The trend is good and the price is in a reasonable buying range.';
  }

  const reasonsToBuy: string[] = [];
  const reasonsNotToBuy: string[] = [];
  const notes: string[] = [];
  if (strong) reasonsToBuy.push(...signal!.reasons.slice(0, 3));
  else if (weak) reasonsNotToBuy.push(...signal!.reasons.slice(0, 3));
  else if (signal) notes.push('The price trend is neither clearly up nor down');
  if (losingMoney) reasonsNotToBuy.push(`The company is making a loss (EPS ${fundamentals!.eps})`);
  else if (fundamentals?.peRatio && fundamentals.peRatio > EXPENSIVE_PE) {
    reasonsNotToBuy.push(`The share is expensive for what the company earns (P/E ${fundamentals.peRatio})`);
  } else if (fundamentals?.eps) {
    reasonsToBuy.push(`The company is profitable (EPS ${fundamentals.eps}, P/E ${fundamentals.peRatio ?? 'not available'})`);
  }
  if (badNews) reasonsNotToBuy.push('Recent news is negative');
  else if (news?.mood === 'GOOD') reasonsToBuy.push('Recent news is positive');
  if (signal && !signal.liquid) reasonsNotToBuy.push('Few shares trade each day, so it may be hard to sell');
  const weakMarket = marketStrengthPct !== null && marketStrengthPct < WEAK_MARKET_PCT;
  if (weakMarket) {
    notes.push(
      `The whole market is weak: only ${Math.round(marketStrengthPct)}% of shares are above their 50-day average. In our one-year test, even strong shares lost a little on average in a falling market`,
    );
  }

  let plan: BuyAdvice['plan'] = null;
  if (signal && action !== 'AVOID' && !belowStop) {
    const entry = action === 'BUY' ? price : Math.min(price, signal.buyZone.high);
    plan = {
      buyLow: signal.buyZone.low,
      buyHigh: signal.buyZone.high,
      sellLow: signal.sellZone.low,
      sellHigh: signal.sellZone.high,
      stopLoss: signal.stopLoss,
      possibleGainPct: round1(gainAt(entry)),
      possibleLossPct: round1(lossAt(entry)),
    };
  }

  // Buy signals have only a small tested advantage, so confidence is never HIGH for buying.
  let confidence: Confidence = 'MEDIUM';
  if (!signal || !news || (action === 'BUY' && weakMarket)) confidence = 'LOW';
  else if (action === 'AVOID' && weak && badNews) confidence = 'HIGH';

  return { action, confidence, headline, reasonsToBuy, reasonsNotToBuy, notes, plan };
}
