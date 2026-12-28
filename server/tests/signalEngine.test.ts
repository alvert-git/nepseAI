import assert from 'node:assert/strict';
import test from 'node:test';
import { adjustForCorporateActions, computeSignal, rsi, type Candle } from '../src/services/signalEngine';
import { runSignalBacktest } from '../src/services/signalBacktest';

function series(closes: number[], turnover = 5_000_000): Candle[] {
  return closes.map((close, i) => ({
    date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
    open: close,
    high: close * 1.01,
    low: close * 0.99,
    close,
    prevClose: i ? closes[i - 1] : null,
    volume: 10_000,
    turnover,
  }));
}
const wave = (i: number) => Math.sin(i / 2) * 4;

test('computeSignal needs enough history', () => {
  assert.equal(computeSignal(series(Array(59).fill(100))), null);
});

test('steady uptrend scores as a buy and downtrend as a sell, with ordered price zones', () => {
  const up = computeSignal(series(Array.from({ length: 120 }, (_, i) => 200 + i + wave(i))))!;
  const down = computeSignal(series(Array.from({ length: 120 }, (_, i) => 400 - i + wave(i))))!;
  assert.ok(up.score >= 25, `up ${up.score}`);
  assert.ok(down.score <= -25, `down ${down.score}`);
  for (const s of [up, down]) {
    assert.ok(s.stopLoss < s.buyZone.low);
    assert.ok(s.buyZone.low <= s.buyZone.high);
    assert.ok(s.buyZone.high < s.sellZone.low);
    assert.ok(s.sellZone.low <= s.sellZone.high);
  }
});

test('bonus share price adjustment is not treated as a crash', () => {
  const rows = series(Array.from({ length: 100 }, (_, i) => (i < 90 ? 500 : 250)));
  rows[90].prevClose = 250; // NEPSE publishes the adjusted previous close on the ex-date
  const adjusted = adjustForCorporateActions(rows);
  assert.equal(adjusted[0].close, 250);
  assert.equal(adjusted[99].close, 250);
});

test('a genuine fall is left alone and zero prices are dropped', () => {
  const rows = series([100, 0, 91, 82]);
  rows[2].prevClose = 100;
  assert.deepEqual(adjustForCorporateActions(rows).map((c) => c.close), [100, 91, 82]);
});

test('thinly traded shares are marked as not liquid', () => {
  assert.equal(computeSignal(series(Array(80).fill(100), 50_000))!.liquid, false);
});

test('rsi is bounded and neutral when flat', () => {
  assert.equal(rsi(Array(30).fill(100)), 50);
  assert.equal(rsi(Array.from({ length: 30 }, (_, i) => i + 1)), 100);
});

test('backtest signals do not change when future prices change', () => {
  const closes = Array.from({ length: 120 }, (_, i) => 200 + i + wave(i));
  const altered = closes.map((c, i) => (i > 90 ? c * 0.5 : c));
  const a = runSignalBacktest(new Map([['X', series(closes)]]));
  const b = runSignalBacktest(new Map([['X', series(altered)]]));
  const upTo = (xs: typeof a) => xs.slice(0, 31).map((s) => s.action);
  assert.deepEqual(upTo(a), upTo(b));
});
