import assert from 'node:assert/strict';
import test from 'node:test';
import { adviseHolding, type AdvisorInput, type AdvisorSignal } from '../src/services/holdingAdvisor';

const signal = (action: AdvisorSignal['action']): AdvisorSignal => ({
  action,
  asOf: '2026-12-28',
  liquid: true,
  stopLoss: 90,
  sellZone: { low: 120, high: 125 },
  reasons: ['a', 'b'],
});
const base: AdvisorInput = {
  ltp: 100,
  units: 11,
  netProfitLossPct: 5,
  breakEvenPrice: 95,
  targetPrice: 130,
  stopLossPrice: null,
  daysToLongTerm: null,
  portfolioWeightPct: 10,
  signal: signal('HOLD'),
  news: { mood: 'NEUTRAL', seriousBadNews: false, summary: '' },
  fundamentals: null,
};
const act = (change: Partial<AdvisorInput>) => adviseHolding({ ...base, ...change }).action;

test('target and stop-loss decide first', () => {
  assert.equal(act({ ltp: 130 }), 'SELL_PART');
  assert.equal(act({ ltp: 130, signal: signal('SELL') }), 'SELL_NOW');
  assert.equal(act({ stopLossPrice: 100 }), 'SELL_NOW');
  assert.equal(act({ stopLossPrice: 100, signal: signal('BUY') }), 'REVIEW');
});

test('a weak trend alone never says sell', () => {
  assert.equal(act({}), 'HOLD');
  assert.equal(act({ signal: signal('SELL') }), 'HOLD');
  assert.equal(act({ signal: signal('STRONG_SELL') }), 'REVIEW');
});

test('large loss or good profit with a very weak trend suggests selling part', () => {
  assert.equal(act({ netProfitLossPct: -12, signal: signal('STRONG_SELL') }), 'SELL_PART');
  assert.equal(act({ netProfitLossPct: 20, signal: signal('STRONG_SELL') }), 'SELL_PART');
  assert.equal(act({ netProfitLossPct: -12, signal: signal('SELL') }), 'REVIEW');
  assert.equal(act({ netProfitLossPct: -12 }), 'HOLD');
});

test('serious bad news asks for a review but never sells by itself', () => {
  const news = { mood: 'BAD' as const, seriousBadNews: true, summary: '' };
  assert.equal(act({ news }), 'REVIEW');
  assert.equal(act({ news, ltp: 130 }), 'SELL_PART');
});

test('missing signal or news lowers confidence, and part sales are about half', () => {
  assert.equal(adviseHolding({ ...base, signal: null }).confidence, 'LOW');
  assert.equal(adviseHolding({ ...base, news: null }).confidence, 'LOW');
  assert.equal(adviseHolding(base).confidence, 'MEDIUM');
  assert.equal(adviseHolding({ ...base, ltp: 130 }).suggestedUnits, 5);
  assert.equal(adviseHolding({ ...base, ltp: 130, units: 1 }).suggestedUnits, 1);
});
