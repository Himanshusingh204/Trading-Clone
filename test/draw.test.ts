import test from 'node:test';
import assert from 'node:assert/strict';
import { measure, snapTime } from '../shared/draw.ts';

const bars = [100, 200, 300].map((time) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 0 }));

test('a drawing point lands on the bar that contains it, on any timeframe', () => {
  assert.equal(snapTime(bars, 250), 200);
  assert.equal(snapTime(bars, 300), 300);
  assert.equal(snapTime(bars, 999), 300);
  assert.equal(snapTime(bars, 50), null);
});

test('measure reports the move and how many candles it took, in either order', () => {
  const a = { time: 100, price: 200 };
  const b = { time: 300, price: 210 };
  const ab = measure(bars, a, b);
  assert.deepEqual([ab.diff, ab.pct.toFixed(2), ab.candles], [10, '5.00', 2]);
  const ba = measure(bars, b, a);
  assert.deepEqual([ba.diff, ba.pct.toFixed(2), ba.candles], [10, '5.00', 2]);
});
