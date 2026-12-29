import { EXPENSIVE_PE } from './buyAdvisor';
import type { CompanyFundamentals } from './nepseNewsService';
import type { SignalAction } from './signalEngine';

/**
 * Sell or hold rules for a share the user owns. Pure: no network, no database, no AI.
 * Price signals were weak on their own in the one-year test, so a weak trend alone only asks for a review.
 */
export type HoldingAction = 'SELL_NOW' | 'SELL_PART' | 'HOLD' | 'REVIEW';
export type Confidence = 'HIGH' | 'MEDIUM' | 'LOW';

export interface AdvisorSignal {
  action: SignalAction;
  asOf: string;
  liquid: boolean;
  stopLoss: number;
  sellZone: { low: number; high: number };
  reasons: string[];
}

export interface NewsReading {
  mood: 'GOOD' | 'BAD' | 'MIXED' | 'NEUTRAL';
  seriousBadNews: boolean;
  summary: string;
}

export interface AdvisorInput {
  ltp: number;
  units: number;
  netProfitLossPct: number;
  breakEvenPrice: number;
  targetPrice: number;
  stopLossPrice: number | null;
  /** Days until the earliest short-term lot gets the lower tax rate; null when none is waiting. */
  daysToLongTerm: number | null;
  portfolioWeightPct: number;
  signal: AdvisorSignal | null;
  news: NewsReading | null;
  fundamentals: CompanyFundamentals | null;
}

export interface HoldingAdvice {
  action: HoldingAction;
  confidence: Confidence;
  headline: string;
  suggestedUnits: number | null;
  reasonsToSell: string[];
  reasonsToHold: string[];
  notes: string[];
  whatWouldChange: string[];
}

export const LOSS_LIMIT_PCT = -10;
export const HEAVY_WEIGHT_PCT = 25;
const GOOD_PROFIT_PCT = 15;
const TAX_WAIT_DAYS = 45;

const rs = (n: number) => `Rs. ${n.toFixed(2)}`;

export function adviseHolding(input: AdvisorInput): HoldingAdvice {
  const { ltp, netProfitLossPct: pnl, signal, news, fundamentals } = input;
  const strongSell = signal?.action === 'STRONG_SELL';
  const weak = strongSell || signal?.action === 'SELL';
  const strong = signal?.action === 'BUY' || signal?.action === 'STRONG_BUY';
  const targetHit = ltp >= input.targetPrice;
  const stopHit = input.stopLossPrice !== null && ltp <= input.stopLossPrice;
  const bigLoss = pnl <= LOSS_LIMIT_PCT;
  const losingMoney = fundamentals?.eps != null && fundamentals.eps < 0;

  let action: HoldingAction = 'HOLD';
  let headline = 'No strong reason to sell right now.';
  if (stopHit) {
    action = strong ? 'REVIEW' : 'SELL_NOW';
    headline = strong
      ? 'The price is at your stop-loss, but the trend is recovering. Decide whether to keep your limit.'
      : 'The price has reached your stop-loss.';
  } else if (targetHit) {
    action = weak ? 'SELL_NOW' : 'SELL_PART';
    headline = weak
      ? 'Your target is reached and the trend is weakening.'
      : 'Your target is reached. Take some profit and let the rest run.';
  } else if (bigLoss && (strongSell || (weak && losingMoney))) {
    action = 'SELL_PART';
    headline = 'The loss is large and the share is still weak. Selling part limits further damage.';
  } else if (strongSell && pnl >= GOOD_PROFIT_PCT) {
    action = 'SELL_PART';
    headline = 'You have a good profit and the trend has turned weak. Consider protecting part of it.';
  } else if (strongSell || (bigLoss && weak)) {
    action = 'REVIEW';
    headline = 'The price trend is weak. Check whether your reason for owning this share still holds.';
  }
  if (action === 'HOLD' && news?.seriousBadNews) {
    action = 'REVIEW';
    headline = 'There is serious bad news. Read it before deciding to keep holding.';
  }

  const reasonsToSell: string[] = [];
  const reasonsToHold: string[] = [];
  const notes: string[] = [];
  if (stopHit) reasonsToSell.push(`Price is at or below your stop-loss of ${rs(input.stopLossPrice!)}`);
  if (targetHit) reasonsToSell.push(`Price has reached your target of ${rs(input.targetPrice)}`);
  if (pnl > 0) reasonsToHold.push(`You are ${pnl.toFixed(1)}% in profit after fees and tax`);
  else if (pnl < 0) {
    (bigLoss ? reasonsToSell : notes).push(
      `You are ${Math.abs(pnl).toFixed(1)}% in loss after fees; break-even is ${rs(input.breakEvenPrice)}`,
    );
  }
  if (weak) reasonsToSell.push(...signal!.reasons.slice(0, 3));
  else if (strong) reasonsToHold.push(...signal!.reasons.slice(0, 3));
  else if (signal) notes.push('The price trend is neither clearly up nor down');
  else notes.push('There is no recent price signal for this share');
  if (losingMoney) reasonsToSell.push(`The company is making a loss (EPS ${fundamentals!.eps})`);
  else if (fundamentals?.peRatio && fundamentals.peRatio > EXPENSIVE_PE) {
    notes.push(`The share is expensive for what the company earns (P/E ${fundamentals.peRatio})`);
  } else if (fundamentals?.eps) {
    reasonsToHold.push(`The company is profitable (EPS ${fundamentals.eps}, P/E ${fundamentals.peRatio ?? 'not available'})`);
  }
  if (news?.mood === 'BAD' || news?.seriousBadNews) reasonsToSell.push('Recent news is negative');
  if (news?.mood === 'GOOD') reasonsToHold.push('Recent news is positive');
  if (input.portfolioWeightPct >= HEAVY_WEIGHT_PCT) {
    reasonsToSell.push(`This share is ${Math.round(input.portfolioWeightPct)}% of your portfolio, which is a concentrated risk`);
  }
  if (input.daysToLongTerm !== null && input.daysToLongTerm <= TAX_WAIT_DAYS && pnl > 0) {
    reasonsToHold.push(`Some units reach the lower long-term tax rate in ${input.daysToLongTerm} day(s)`);
  }
  if (signal && !signal.liquid) notes.push('This share trades thinly, so it may be hard to sell at the shown price');

  const whatWouldChange: string[] = [];
  if (!targetHit) whatWouldChange.push(`Take profit if it reaches your target of ${rs(input.targetPrice)}`);
  if (!stopHit) {
    // With no limit set by the user, suggest the chart level.
    const chart = signal && signal.stopLoss > 0 && signal.stopLoss < ltp ? signal.stopLoss : null;
    const limit = input.stopLossPrice ?? chart;
    if (limit !== null) {
      whatWouldChange.push(
        `Reconsider selling if it falls below ${rs(limit)}${input.stopLossPrice === null ? ' (suggested stop-loss)' : ''}`,
      );
    }
  }
  if (action === 'REVIEW' || action === 'SELL_PART') {
    whatWouldChange.push('Holding becomes more reasonable if the price trend turns up again');
  }

  let confidence: Confidence = 'MEDIUM';
  if (!signal || !news || action === 'REVIEW') confidence = 'LOW';
  else if (signal.liquid && ((stopHit && weak) || (targetHit && weak))) confidence = 'HIGH';

  return {
    action,
    confidence,
    headline,
    suggestedUnits:
      action === 'SELL_NOW' ? input.units : action === 'SELL_PART' ? Math.max(1, Math.floor(input.units / 2)) : null,
    reasonsToSell,
    reasonsToHold,
    notes,
    whatWouldChange,
  };
}
