/**
 * Rule-based swing signals (holding period: weeks to months). Pure functions only: no network, no database.
 */
export interface Candle {
  date: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  /** NEPSE's previous close, which is already adjusted on bonus/rights book-close days. */
  prevClose: number | null;
  volume: number;
  turnover: number;
}

export type SignalAction = 'STRONG_BUY' | 'BUY' | 'HOLD' | 'SELL' | 'STRONG_SELL';

export interface PriceZone {
  low: number;
  high: number;
}

export interface ShareSignalResult {
  action: SignalAction;
  /** -100 (weakest) to +100 (strongest). */
  score: number;
  close: number;
  asOf: string;
  /** False for thinly traded shares, which can be hard to sell. */
  liquid: boolean;
  buyZone: PriceZone;
  sellZone: PriceZone;
  stopLoss: number;
  reasons: string[];
  metrics: {
    sma20: number;
    sma50: number;
    rsi14: number;
    macdHistogram: number;
    volumeRatio: number;
    rangePosition: number;
    avgTurnover20: number;
  };
}

export const MIN_CANDLES = 60;
export const STRONG_SCORE = 60;
export const NORMAL_SCORE = 25;
export const MIN_AVG_TURNOVER = 1_000_000; // Rs. per day

const round2 = (n: number) => Math.round(n * 100) / 100;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Scales prices before each bonus/rights adjustment so the ex-date drop does not look like a crash. */
export function adjustForCorporateActions(candles: Candle[]): Candle[] {
  const valid = candles.filter((c) => c.close > 0);
  const out: Candle[] = new Array(valid.length);
  let factor = 1;
  for (let i = valid.length - 1; i >= 0; i -= 1) {
    const c = valid[i];
    out[i] = {
      ...c,
      open: (c.open > 0 ? c.open : c.close) * factor,
      high: (c.high > 0 ? c.high : c.close) * factor,
      low: (c.low > 0 ? c.low : c.close) * factor,
      close: c.close * factor,
      volume: c.volume / factor,
    };
    if (i > 0 && c.prevClose && c.prevClose > 0) {
      const ratio = c.prevClose / valid[i - 1].close;
      if (ratio > 0.2 && ratio < 0.98) factor *= ratio;
    }
  }
  return out;
}

function emaSeries(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out = [values[0]];
  for (let i = 1; i < values.length; i += 1) out.push(values[i] * k + out[i - 1] * (1 - k));
  return out;
}

export function rsi(closes: number[], period = 14): number {
  if (closes.length <= period) return 50;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < closes.length; i += 1) {
    const change = closes[i] - closes[i - 1];
    const up = Math.max(0, change);
    const down = Math.max(0, -change);
    if (i <= period) {
      gain += up / period;
      loss += down / period;
    } else {
      gain = (gain * (period - 1) + up) / period;
      loss = (loss * (period - 1) + down) / period;
    }
  }
  if (gain === 0 && loss === 0) return 50;
  return loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
}

function averageTrueRange(candles: Candle[], period = 14): number {
  const ranges = candles.slice(-period - 1).map((c, i, arr) => {
    if (i === 0) return c.high - c.low;
    const prev = arr[i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev));
  });
  return mean(ranges.slice(1));
}

function toAction(score: number): SignalAction {
  if (score >= STRONG_SCORE) return 'STRONG_BUY';
  if (score >= NORMAL_SCORE) return 'BUY';
  if (score <= -STRONG_SCORE) return 'STRONG_SELL';
  if (score <= -NORMAL_SCORE) return 'SELL';
  return 'HOLD';
}

/** Expects adjusted candles, oldest first. Returns null when there is too little history. */
export function computeSignal(candles: Candle[]): ShareSignalResult | null {
  if (candles.length < MIN_CANDLES) return null;
  const closes = candles.map((c) => c.close);
  const last = candles[candles.length - 1];
  const close = last.close;
  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(reason);
  };

  // Trend: up to 40 points
  const sma20 = mean(closes.slice(-20));
  const sma50 = mean(closes.slice(-50));
  const sma20Before = mean(closes.slice(-30, -10));
  if (close > sma50) add(15, 'Price is above its 50-day average');
  else add(-15, 'Price is below its 50-day average');
  if (sma20 > sma50) add(15, '20-day average is above the 50-day average');
  else add(-15, '20-day average is below the 50-day average');
  if (sma20 > sma20Before * 1.01) add(10, 'Short-term trend is rising');
  else if (sma20 < sma20Before * 0.99) add(-10, 'Short-term trend is falling');

  // Momentum: up to 30 points
  const rsi14 = rsi(closes);
  if (rsi14 >= 75) add(-10, `Price has risen very fast and may pull back (RSI ${Math.round(rsi14)})`);
  else if (rsi14 >= 50) add(15, `Momentum is positive (RSI ${Math.round(rsi14)})`);
  else if (rsi14 < 40) add(-15, `Momentum is weak (RSI ${Math.round(rsi14)})`);
  const ema12 = emaSeries(closes, 12);
  const ema26 = emaSeries(closes, 26);
  const macd = ema12.map((v, i) => v - ema26[i]);
  const macdHistogram = macd[macd.length - 1] - emaSeries(macd, 9)[macd.length - 1];
  if (macdHistogram > 0) add(15, 'Momentum is improving (MACD)');
  else if (macdHistogram < 0) add(-15, 'Momentum is fading (MACD)');

  // Volume: up to 15 points
  const volumes = candles.map((c) => c.volume);
  const volumeRatio = mean(volumes.slice(-5)) / Math.max(1, mean(volumes.slice(-50)));
  const fiveDayReturn = close / closes[closes.length - 6] - 1;
  if (volumeRatio >= 1.3 && fiveDayReturn > 0) add(15, 'Rising on higher than usual volume');
  else if (volumeRatio >= 1.3 && fiveDayReturn < 0) add(-15, 'Falling on higher than usual volume');

  // Position in the past year's range: up to 15 points
  const high = Math.max(...candles.map((c) => c.high));
  const low = Math.min(...candles.map((c) => c.low));
  const rangePosition = high > low ? (close - low) / (high - low) : 0.5;
  if (rangePosition >= 0.7) add(15, "Trading in the upper part of its yearly range");
  else if (rangePosition <= 0.3) add(-15, "Trading in the lower part of its yearly range");

  const atr = averageTrueRange(candles);
  const recent = candles.slice(-20);
  const support = Math.min(...recent.map((c) => c.low));
  const resistance = Math.max(...candles.slice(-60).map((c) => c.high));
  const buyLow = Math.max(support, sma20 - atr);
  const buyHigh = Math.max(buyLow, sma20 + atr * 0.25);
  const sellLow = Math.max(resistance, close + atr * 2, buyHigh + atr * 2);
  const avgTurnover20 = mean(recent.map((c) => c.turnover));

  return {
    action: toAction(score),
    score,
    close: round2(close),
    asOf: last.date,
    liquid: avgTurnover20 >= MIN_AVG_TURNOVER,
    buyZone: { low: round2(buyLow), high: round2(buyHigh) },
    sellZone: { low: round2(sellLow), high: round2(sellLow + atr) },
    stopLoss: round2(Math.max(0, buyLow - atr * 1.5)),
    reasons,
    metrics: {
      sma20: round2(sma20),
      sma50: round2(sma50),
      rsi14: round2(rsi14),
      macdHistogram: round2(macdHistogram),
      volumeRatio: round2(volumeRatio),
      rangePosition: round2(rangePosition),
      avgTurnover20: Math.round(avgTurnover20),
    },
  };
}
