import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateBrokerCommission,
  calculateTransactionFees,
  computeHoldingDays,
  evaluateHolding,
} from '../src/services/nepseTaxes';

test('NEPSE broker commission slabs apply correctly across tiers', () => {
  assert.equal(calculateBrokerCommission(1500), 10); // Rs. 10 minimum up to 2,500
  assert.equal(calculateBrokerCommission(10000), 36); // 0.36%
  assert.equal(calculateBrokerCommission(100000), 330); // 0.33%
  assert.equal(calculateBrokerCommission(1000000), 3100); // 0.31%
  assert.equal(calculateBrokerCommission(5000000), 13500); // 0.27%
  assert.equal(calculateBrokerCommission(20000000), 48000); // 0.24%
});

test('Transaction fees include broker commission, SEBON 0.015%, and DP Rs. 25', () => {
  const fees = calculateTransactionFees(100000);
  assert.equal(fees.brokerCommission, 330);
  assert.equal(fees.sebonFee, 15);
  assert.equal(fees.dpCharge, 25);
  assert.equal(fees.totalCharges, 370);
});

test('evaluateHolding calculates short-term CGT (5%) and today P&L accurately', () => {
  const asOf = new Date('2026-11-26T00:00:00Z');
  const buyDate = new Date('2026-08-01T00:00:00Z'); // < 365 days
  const result = evaluateHolding({
    units: 100,
    buyPrice: 500,
    currentPrice: 600,
    previousClose: 580,
    purchaseDate: buyDate,
    asOf,
  });

  assert.equal(result.isLongTerm, false);
  assert.equal(result.cgtRate, 0.05);
  assert.equal(result.buyGross, 50000);
  assert.equal(result.sellGross, 60000);
  assert.equal(result.grossProfitLoss, 10000);
  assert.equal(result.todaysProfitLoss, 2000);
  assert.ok(result.cgtAmount > 0);
  assert.ok(result.netProfitLoss < result.grossProfitLoss);
  assert.ok(result.netReceivable < result.sellGross);
});

test('evaluateHolding applies lower long-term CGT (3.75%) after 365 days and 0 CGT on loss', () => {
  const asOf = new Date('2026-11-26T00:00:00Z');
  const longTermBuy = new Date('2025-01-01T00:00:00Z');
  assert.ok(computeHoldingDays(longTermBuy, asOf) > 365);

  const profitResult = evaluateHolding({
    units: 100,
    buyPrice: 400,
    currentPrice: 550,
    previousClose: 550,
    purchaseDate: longTermBuy,
    asOf,
  });
  assert.equal(profitResult.isLongTerm, true);
  assert.equal(profitResult.cgtRate, 0.0375);
  assert.ok(profitResult.cgtAmount > 0);

  const lossResult = evaluateHolding({
    units: 100,
    buyPrice: 600,
    currentPrice: 500,
    previousClose: 510,
    purchaseDate: longTermBuy,
    asOf,
  });
  assert.equal(lossResult.cgtAmount, 0);
  assert.ok(lossResult.netProfitLoss < 0);
});
