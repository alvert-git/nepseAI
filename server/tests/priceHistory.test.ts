import assert from 'node:assert/strict';
import test from 'node:test';
import { completedDays } from '../src/services/priceHistoryService';

test('completedDays leaves out today until prices are final at 15:05 Nepal time', () => {
  assert.equal(completedDays(new Date('2026-12-28T09:15:00Z')).at(-1), '2026-12-27'); // 15:00 NST
  assert.equal(completedDays(new Date('2026-12-28T09:20:00Z')).at(-1), '2026-12-28'); // 15:05 NST
  assert.equal(completedDays(new Date('2026-12-28T18:30:00Z')).at(-1), '2026-12-28'); // 00:15 NST on the 29th
  assert.equal(completedDays().length, 10);
});
