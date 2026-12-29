import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateHolding } from '../src/services/nepseTaxes';
import { allocateSale, type SellableLot } from '../src/services/saleAllocator';

const lot = (id: string, units: number, buyPrice: number, date: string, type: SellableLot['acquisitionType'] = 'MARKET') => ({
  id,
  units,
  buyPrice,
  purchaseDate: new Date(`${date}T00:00:00Z`),
  acquisitionType: type,
});
const soldAt = new Date('2026-12-28T00:00:00Z');

test('selling a whole lot matches the portfolio valuation', () => {
  const l = lot('a', 100, 500, '2026-08-01');
  const sale = allocateSale({ lots: [l], units: 100, sellPrice: 600, soldAt, taxConfig: {} })!;
  const value = evaluateHolding({ ...l, currentPrice: 600, asOf: soldAt });
  assert.ok(Math.abs(sale.netProfit - value.netProfitLoss) < 0.02);
  assert.ok(Math.abs(sale.netReceived - value.netReceivable) < 0.02);
});

test('oldest shares are sold first, and fees are charged once', () => {
  const lots = [lot('new', 50, 300, '2026-10-01'), lot('old', 50, 200, '2025-01-01')];
  const sale = allocateSale({ lots, units: 70, sellPrice: 400, soldAt, taxConfig: {} })!;
  assert.deepEqual(sale.used.map((u) => [u.lotId, u.units]), [['old', 50], ['new', 20]]);
  assert.equal(sale.fees, 130); // 28,000: broker 100.80 + SEBON 4.20 + DP 25
});

test('cannot sell more than was held on the sale date', () => {
  const lots = [lot('a', 10, 100, '2026-12-01')];
  assert.equal(allocateSale({ lots, units: 11, sellPrice: 100, soldAt, taxConfig: {} }), null);
  assert.equal(
    allocateSale({ lots, units: 5, sellPrice: 100, soldAt: new Date('2026-11-01T00:00:00Z'), taxConfig: {} }),
    null,
  );
});

test('bonus shares cost nothing but are taxed from face value; IPO shares have no buying fees', () => {
  const bonus = evaluateHolding({ units: 10, buyPrice: 100, currentPrice: 500, acquisitionType: 'BONUS' });
  assert.equal(bonus.totalCostBasis, 0);
  assert.ok(Math.abs(bonus.capitalGain - (5000 - bonus.sellFeesBeforeCgt.totalCharges - 1000)) < 0.01);
  const ipo = evaluateHolding({ units: 10, buyPrice: 100, currentPrice: 500, acquisitionType: 'IPO' });
  assert.equal(ipo.totalCostBasis, 1000);
});

test('the real amount received replaces the estimate', () => {
  const sale = allocateSale({
    lots: [lot('a', 10, 100, '2026-12-01')], units: 10, sellPrice: 200, soldAt, taxConfig: {}, actualReceived: 1900,
  })!;
  assert.equal(sale.netReceived, 1900);
  assert.equal(sale.netProfit, Math.round((1900 - sale.costBasis) * 100) / 100);
});
