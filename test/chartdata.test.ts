import test from 'node:test';
import assert from 'node:assert/strict';
import { barsFor, heikinAshi, rangeStart, snapPrice } from '../shared/chartdata.ts';
import { shortName } from '../shared/symbols.ts';
import { reviewPlan } from '../shared/planner.ts';

const bar = (time: number, open: number, high: number, low: number, close: number) => ({ time, open, high, low, close, volume: 1 });
const at = (day: number, hour: number) => Date.UTC(2026, 11, day, hour, 45) / 1000;

test('daily and weekly candles are built from hourly ones', () => {
  // Thu 24, Mon 28 Dec 2026, 10:15 and 11:15 in India.
  const hour = [bar(at(24, 4), 10, 12, 9, 11), bar(at(24, 5), 11, 15, 10, 14), bar(at(28, 4), 20, 22, 19, 21)];
  const data = { five: [], hour };
  const days = barsFor(data, 'IN', 1440);
  assert.deepEqual(days.map((b) => [b.open, b.high, b.low, b.close]), [[10, 15, 9, 14], [20, 22, 19, 21]]);
  assert.equal(barsFor(data, 'IN', 10080).length, 2);
});

test('heikin ashi smooths without moving the times', () => {
  const [a, b] = heikinAshi([bar(1, 10, 14, 8, 12), bar(2, 12, 16, 11, 15)]);
  assert.deepEqual([a.open, a.close], [11, 11]);
  assert.deepEqual([b.time, b.open, b.close, b.high, b.low], [2, 11, 13.5, 16, 11]);
});

test('magnet picks the nearest of open, high, low and close', () => {
  assert.equal(snapPrice(bar(1, 10, 20, 5, 15), 18), 20);
  assert.equal(snapPrice(bar(1, 10, 20, 5, 15), 6), 5);
});

test('a range starts the asked number of days before the last bar', () => {
  assert.equal(rangeStart([bar(0, 1, 1, 1, 1), bar(86400, 1, 1, 1, 1), bar(10 * 86400, 1, 1, 1, 1)], 5), 2);
});

test('a plan that is exactly 1:3 is not called weak because of rounding', () => {
  assert.deepEqual(reviewPlan({ entry: 281.77, stop: 283.19, target: 277.52, capital: 2000, riskPct: 1 }).warnings, []);
});

test('indices and NSE symbols are shown by the names people use', () => {
  assert.deepEqual(['^NSEI', '^NSEBANK', '^BSESN', 'TCS.NS', 'AAPL'].map(shortName), ['NIFTY 50', 'BANK NIFTY', 'SENSEX', 'TCS', 'AAPL']);
});

test('renko makes bricks only after a full move', () => {
  const bar = (time: number, close: number) => ({ time, open: close, high: close, low: close, close, volume: 1 });
  const bricks = renko([bar(1, 100), bar(2, 104), bar(3, 125), bar(4, 118), bar(5, 104)], 10);
  assert.deepEqual(bricks.map((b) => [b.time, b.open, b.close]), [[3, 100, 120], [5, 120, 110]]);
});
import { renko } from '../shared/chartdata.ts';
