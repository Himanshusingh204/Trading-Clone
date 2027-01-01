import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adx, candlePattern, donchian, stochastic } from '../shared/indicators.ts';
import { compare } from '../shared/strategies.ts';
import { demoCandles } from '../shared/demo.ts';
import { resample } from '../shared/resample.ts';

const bar = (open: number, high: number, low: number, close: number, time = 0) => ({ time, open, high, low, close, volume: 1 });
const rising = Array.from({ length: 60 }, (_, i) => bar(i, i + 1.5, i - 0.5, i + 1, i));

test('a steady rise reads as a strong trend near the top of its range', () => {
  assert.ok(adx(rising).at(-1)! > 25);
  assert.ok(stochastic(rising).at(-1)! > 90);
  assert.equal(donchian(rising).upper.at(-1), 59.5);
});

test('candle shapes are named', () => {
  assert.match(candlePattern([bar(10, 11, 8, 9), bar(8.5, 11, 8, 10.5)])!, /Bullish engulfing/);
  assert.match(candlePattern([bar(1, 2, 0, 1.5), bar(10, 10.9, 7, 10.8)])!, /Hammer/);
  assert.equal(candlePattern([bar(1, 2, 1, 2), bar(2, 3, 2, 3)]), null);
});

test('comparison reports all four rules on both parts of the history', () => {
  const five = demoCandles('AAPL', 'US', 5, 60);
  const rows = compare({ five, hour: resample(five, 60, 'US') }, 'US', 0.05);
  assert.equal(rows.length, 4);
  assert.ok(rows.every((r) => Number.isFinite(r.earlier.pct) && Number.isFinite(r.later.pct)));
  assert.ok(rows.some((r) => r.earlier.trades > 0));
});
