import test from 'node:test';
import assert from 'node:assert/strict';
import { barsFor, dayChange, followHour, heikinAshi, rangeStart, snapPrice } from '../shared/chartdata.ts';
import { withoutAuction } from '../shared/resample.ts';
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

test('the day change uses the last two daily closes, even when the live day is listed twice', () => {
  const day = 86400;
  // NIFTY on 1 Jan 2027: the change is from 25,309.90, not from an older close.
  assert.equal(dayChange([0, day, 4 * day], [25078.65, 25309.9, 25275.5])!.pct.toFixed(2), '-0.14');
  // The live price comes as a second candle, six hours into the same day.
  assert.equal(dayChange([0, day, day + 21600], [100, 105, 110])!.pct.toFixed(2), '10.00');
  assert.equal(dayChange([0, day, 2 * day - 3600], [100, 110, 121])!.pct.toFixed(2), '10.00', 'summer time');
  assert.equal(dayChange([0, day], [100, null]), null);
  assert.equal(dayChange([], []), null);
});

test('auction candles that never moved are dropped for India only', () => {
  const at = (h: number, m: number) => Date.UTC(2026, 9, 6, h, m) / 1000 - 19800;
  const flat = (time: number) => ({ time, open: 5, high: 5, low: 5, close: 5, volume: 0 });
  const moved = { ...flat(at(15, 20)), high: 6 };
  assert.deepEqual(withoutAuction([flat(at(15, 10)), flat(at(15, 15)), moved, flat(at(15, 25))], 'IN').map((b) => b.time), [at(15, 10), at(15, 20)]);
  assert.equal(withoutAuction([flat(at(15, 15))], 'US').length, 1);
});

test('a live 5m price moves the 1h candle it belongs to, and starts the next one', () => {
  const c = (time: number, close: number, high = close, low = close) => ({ time, open: 10, high, low, close, volume: 1 });
  const data = { five: [c(3600, 11), c(3900, 15, 16, 9)], hour: [c(0, 10), c(3600, 11, 12, 10)] };
  followHour(data, 'GL');
  assert.deepEqual([data.hour.length, data.hour[1].close, data.hour[1].high, data.hour[1].low], [2, 15, 16, 9]);
  data.five.push(c(7200, 20));
  followHour(data, 'GL');
  assert.deepEqual([data.hour.length, data.hour[2].time, data.hour[2].close], [3, 7200, 20]);
});
