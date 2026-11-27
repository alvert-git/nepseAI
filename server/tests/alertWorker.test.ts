import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldTriggerPriceAlert } from '../src/services/alertWorker';
import { isNepseMarketHours } from '../src/services/nepseDataService';

test('shouldTriggerPriceAlert fires when LTP >= target and respects cooldown', () => {
  const now = new Date('2026-11-26T06:30:00Z'); // 12:15 NST Thursday

  assert.equal(
    shouldTriggerPriceAlert({
      alertEnabled: true,
      ltp: 610,
      targetSellPrice: 600,
      lastAlertedPrice: null,
      lastAlertedAt: null,
      now,
    }),
    true,
  );

  assert.equal(
    shouldTriggerPriceAlert({
      alertEnabled: true,
      ltp: 599,
      targetSellPrice: 600,
      lastAlertedPrice: null,
      lastAlertedAt: null,
      now,
    }),
    false,
  );

  // Within 12h cooldown and <3% further gain -> skip
  const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);
  assert.equal(
    shouldTriggerPriceAlert({
      alertEnabled: true,
      ltp: 615,
      targetSellPrice: 600,
      lastAlertedPrice: 610,
      lastAlertedAt: twoHoursAgo,
      now,
    }),
    false,
  );

  // Within 12h cooldown but jumped >= 3% above last alerted price -> fire again
  assert.equal(
    shouldTriggerPriceAlert({
      alertEnabled: true,
      ltp: 635,
      targetSellPrice: 600,
      lastAlertedPrice: 610,
      lastAlertedAt: twoHoursAgo,
      now,
    }),
    true,
  );
});

test('isNepseMarketHours matches Sun-Thu 11:00-15:00 NST and excludes Fri-Sat', () => {
  // Thursday 2026-11-26 12:00 NST == 06:15 UTC
  assert.equal(isNepseMarketHours(new Date('2026-11-26T06:15:00Z')), true);
  // Thursday 2026-11-26 16:00 NST == 10:15 UTC (closed)
  assert.equal(isNepseMarketHours(new Date('2026-11-26T10:15:00Z')), false);
  // Friday 2026-11-27 12:00 NST == 06:15 UTC (weekend in Nepal)
  assert.equal(isNepseMarketHours(new Date('2026-11-27T06:15:00Z')), false);
  // Sunday 2026-11-29 11:30 NST == 05:45 UTC (open)
  assert.equal(isNepseMarketHours(new Date('2026-11-29T05:45:00Z')), true);
});
