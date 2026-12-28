import {
  adjustForCorporateActions,
  computeSignal,
  MIN_CANDLES,
  type Candle,
  type SignalAction,
} from './signalEngine';

export interface BacktestSample {
  symbol: string;
  date: string;
  action: SignalAction;
  isNew: boolean;
  forwardReturn: number;
  /** Forward return minus the average of all liquid shares over the same days. */
  excessReturn: number;
}

/**
 * Replays the rules day by day using only data known at that close, entering at the NEXT close
 * and exiting `holdDays` trading days later. Fees and tax are not deducted.
 */
export function runSignalBacktest(
  series: Map<string, Candle[]>,
  holdDays = 20,
): BacktestSample[] {
  const raw: Array<Omit<BacktestSample, 'excessReturn'>> = [];
  for (const [symbol, rows] of series) {
    // Adjustment only rescales the past by a constant, so it does not leak future price direction.
    const candles = adjustForCorporateActions(rows);
    let previous: SignalAction | null = null;
    for (let i = MIN_CANDLES - 1; i + 1 + holdDays < candles.length; i += 1) {
      const signal = computeSignal(candles.slice(0, i + 1));
      if (!signal) continue;
      if (signal.liquid) {
        raw.push({
          symbol,
          date: candles[i].date,
          action: signal.action,
          isNew: signal.action !== previous,
          forwardReturn: candles[i + 1 + holdDays].close / candles[i + 1].close - 1,
        });
      }
      previous = signal.action;
    }
  }
  const byDate = new Map<string, { sum: number; n: number }>();
  for (const s of raw) {
    const d = byDate.get(s.date) ?? { sum: 0, n: 0 };
    d.sum += s.forwardReturn;
    d.n += 1;
    byDate.set(s.date, d);
  }
  return raw.map((s) => {
    const d = byDate.get(s.date)!;
    return { ...s, excessReturn: s.forwardReturn - d.sum / d.n };
  });
}
