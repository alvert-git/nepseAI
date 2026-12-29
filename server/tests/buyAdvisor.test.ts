import assert from 'node:assert/strict';
import test from 'node:test';
import { adviseBuying, type BuyInput, type BuySignal } from '../src/services/buyAdvisor';

const signal = (change: Partial<BuySignal> = {}): BuySignal => ({
  action: 'BUY',
  asOf: '2026-12-28',
  liquid: true,
  buyZone: { low: 95, high: 101 },
  sellZone: { low: 120, high: 125 },
  stopLoss: 90,
  reasons: ['a'],
  ...change,
});
const base: BuyInput = {
  price: 100,
  signal: signal(),
  news: { mood: 'GOOD', seriousBadNews: false, summary: '' },
  fundamentals: { sector: null, eps: 20, epsPeriod: null, peRatio: 15, bookValue: 150, pbv: 1 },
  marketStrengthPct: 60,
};
const act = (change: Partial<BuyInput>) => adviseBuying({ ...base, ...change }).action;

test('buys only with a good trend, a fair price, trading activity and no warning signs', () => {
  assert.equal(act({}), 'BUY');
  assert.equal(act({ price: 110 }), 'WAIT');
  assert.equal(act({ price: 89 }), 'WAIT');
  assert.equal(act({ signal: signal({ sellZone: { low: 105, high: 110 } }) }), 'WAIT'); // gain 5%, loss 10%
  assert.equal(act({ signal: signal({ action: 'HOLD' }) }), 'WAIT');
  assert.equal(act({ signal: signal({ liquid: false }) }), 'WAIT');
  assert.equal(act({ signal: null }), 'WAIT');
  assert.equal(act({ news: null }), 'WAIT');
  assert.equal(act({ fundamentals: { ...base.fundamentals!, eps: -3 } }), 'WAIT');
  assert.equal(act({ news: { mood: 'BAD', seriousBadNews: false, summary: '' } }), 'WAIT');
});

test('avoids very weak trends and serious bad news', () => {
  assert.equal(act({ signal: signal({ action: 'STRONG_SELL' }) }), 'AVOID');
  assert.equal(act({ news: { mood: 'MIXED', seriousBadNews: true, summary: '' } }), 'AVOID');
});

test('plan shows possible gain and loss, and is left out when avoiding', () => {
  const { plan } = adviseBuying(base);
  assert.deepEqual([plan!.possibleGainPct, plan!.possibleLossPct], [20, 10]);
  assert.equal(adviseBuying({ ...base, signal: signal({ action: 'STRONG_SELL' }) }).plan, null);
});

test('buying is never high confidence, and is low when news is unread or the market is weak', () => {
  assert.equal(adviseBuying(base).confidence, 'MEDIUM');
  assert.equal(adviseBuying({ ...base, news: null }).confidence, 'LOW');
  assert.equal(adviseBuying({ ...base, marketStrengthPct: 20 }).confidence, 'LOW');
});
