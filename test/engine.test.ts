import test from 'node:test';
import assert from 'node:assert/strict';
import { ema, rsi, atr, supertrend } from '../shared/indicators.ts';
import { resample, closedOnly } from '../shared/resample.ts';
import { sizePosition, scoreSeries } from '../shared/strategy.ts';
import { simulate } from '../shared/backtest.ts';
import { analyze, backtest } from '../shared/signal.ts';
import { demoCandles } from '../shared/demo.ts';
import type { Candle } from '../shared/types.ts';

const bar = (time: number, o: number, h: number, l: number, c: number, v = 100): Candle =>
  ({ time, open: o, high: h, low: l, close: c, volume: v });
/** 2026-03-02 09:15 IST */
const NSE_OPEN = Date.UTC(2026, 2, 2, 3, 45) / 1000;

test('ema of a constant series is that constant, after warm-up', () => {
  const out = ema(Array(10).fill(5), 3);
  assert.ok(Number.isNaN(out[1]));
  assert.equal(out[9], 5);
});

test('rsi is 100 for only rising prices and 0 for only falling', () => {
  const up = Array.from({ length: 30 }, (_, i) => i + 1);
  assert.equal(rsi(up, 14).at(-1), 100);
  assert.equal(rsi([...up].reverse(), 14).at(-1), 0);
});

test('atr equals the fixed bar range when there are no gaps', () => {
  const bars = Array.from({ length: 30 }, (_, i) => bar(i, 10, 11, 9, 10));
  assert.ok(Math.abs(atr(bars, 14).at(-1)! - 2) < 1e-9);
});

test('supertrend points up in a rally and down in a sell-off', () => {
  const up = Array.from({ length: 40 }, (_, i) => bar(i, i, i + 1, i - 1, i + 0.5));
  const down = Array.from({ length: 40 }, (_, i) => bar(i, 100 - i, 101 - i, 99 - i, 99.5 - i));
  assert.equal(supertrend(up).dir.at(-1), 1);
  assert.equal(supertrend(down).dir.at(-1), -1);
});

test('resample merges five-minute bars from the exchange open', () => {
  const fives = [0, 1, 2, 3].map((i) => bar(NSE_OPEN + i * 300, 10 + i, 20 + i, 5 - i, 11 + i, 10));
  const out = resample(fives, 10, 'IN');
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], bar(NSE_OPEN, 10, 21, 4, 12, 20));
});

test('4h NSE bars split at 13:15 and never cross days', () => {
  const hours = [0, 1, 2, 3, 4, 5, 6].map((i) => bar(NSE_OPEN + i * 3600, 1, 2, 0, 1));
  const nextDay = bar(NSE_OPEN + 86400, 1, 2, 0, 1);
  const out = resample([...hours, nextDay], 240, 'IN');
  assert.deepEqual(out.map((b) => b.time), [NSE_OPEN, NSE_OPEN + 4 * 3600, NSE_OPEN + 86400]);
});

test('out-of-session bars are dropped', () => {
  assert.equal(resample([bar(NSE_OPEN - 3600, 1, 1, 1, 1)], 5, 'IN').length, 0);
});

test('a forming candle is excluded until its close time', () => {
  const bars = [bar(NSE_OPEN, 1, 1, 1, 1), bar(NSE_OPEN + 3600, 1, 1, 1, 1)];
  assert.equal(closedOnly(bars, 60, 'IN', NSE_OPEN + 3600 + 60).length, 1);
  assert.equal(closedOnly(bars, 60, 'IN', NSE_OPEN + 7200).length, 2);
});

test('last short 4h bar closes with the market at 15:30', () => {
  const bars = [bar(NSE_OPEN + 4 * 3600, 1, 1, 1, 1)];
  const close = Date.UTC(2026, 2, 2, 10, 0) / 1000; // 15:30 IST
  assert.equal(closedOnly(bars, 240, 'IN', close).length, 1);
});

test('score stays within -100..100', () => {
  for (const s of scoreSeries(demoCandles('X', 'IN', 5, 20))) assert.ok(Number.isNaN(s) || Math.abs(s) <= 100);
});

test('a long plan has stop below entry and targets above; short is mirrored', () => {
  for (const seed of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']) {
    const five = demoCandles(seed, 'US', 5, 60);
    const hour = resample(demoCandles(seed, 'US', 5, 120), 60, 'US');
    const a = analyze({ five, hour }, 'US', five.at(-1)!.time + 3600);
    assert.equal(a.frames.length, 6);
    const p = a.plan;
    if (!p) continue;
    const dir = p.side === 'long' ? 1 : -1;
    assert.ok((p.entry - p.stop) * dir > 0);
    assert.ok((p.target1 - p.entry) * dir > 0);
    assert.ok((p.target2 - p.target1) * dir > 0);
  }
});

test('position size never risks more than asked and never exceeds capital', () => {
  assert.deepEqual(sizePosition(100000, 1, 500, 490), { qty: 100, risk: 1000, cost: 50000 });
  assert.equal(sizePosition(100000, 5, 500, 499).qty, 200); // capped by capital
  assert.equal(sizePosition(100000, 1, 500, 500).qty, 0);
});

test('when stop and target are both inside one bar the stop is assumed first', () => {
  const bars = [bar(0, 100, 100, 100, 100), bar(1, 100, 200, 50, 100)];
  const trades = simulate(bars, [{ side: 'long', stopDist: 10, rr: 2 }, null], 0);
  assert.equal(trades[0].reason, 'stop');
  assert.equal(trades[0].exit, 90);
});

test('entry is the next bar open, never the signal bar', () => {
  const bars = [bar(0, 100, 101, 99, 100), bar(1, 105, 130, 104, 125)];
  const trades = simulate(bars, [{ side: 'long', stopDist: 10, rr: 2 }, null], 0);
  assert.equal(trades[0].entry, 105);
  assert.equal(trades[0].exit, 125);
});

test('a gap through the stop fills at the open, not the stop', () => {
  const bars = [bar(0, 100, 100, 100, 100), bar(1, 100, 101, 99, 100), bar(2, 70, 75, 65, 72)];
  const trades = simulate(bars, [{ side: 'long', stopDist: 10, rr: 2 }, null, null], 0);
  assert.equal(trades[0].exit, 70);
});

test('costs reduce the return of every trade', () => {
  const bars = [bar(0, 100, 100, 100, 100), bar(1, 100, 100, 100, 100)];
  const trades = simulate(bars, [{ side: 'long', stopDist: 10, rr: 2 }, null], 0.1);
  assert.ok(Math.abs(trades[0].pct - -0.1) < 1e-9);
});

test('backtest does not look ahead: adding future bars keeps past trades', () => {
  const five = demoCandles('LOOK', 'US', 5, 60);
  const hour = resample(demoCandles('LOOK', 'US', 5, 120), 60, 'US');
  const cut = five[Math.floor(five.length * 0.6)].time;
  const full = backtest({ five, hour }, 'US', 0.05);
  const part = backtest({ five: five.filter((b) => b.time < cut), hour: hour.filter((b) => b.time + 3600 <= cut) }, 'US', 0.05);
  const settled = part.trades.filter((t) => t.reason !== 'end of data');
  assert.ok(settled.length > 0);
  assert.deepEqual(full.trades.slice(0, settled.length), settled);
});

test('coins are sized in fractions and trade on weekends', () => {
  assert.equal(sizePosition(2000, 1, 100000, 99000, lotStep('GL')).qty, 0.02);
  assert.equal(marketOf('ETH-USD'), 'GL');
  assert.equal(marketOf('GC=F'), 'GL');
  const saturday = Date.parse('2027-01-02T12:00:00Z') / 1000;
  assert.equal(freshness([{ time: saturday - 300, open: 1, high: 1, low: 1, close: 1, volume: 0 }], 'GL', saturday), 'live');
});
import { lotStep, marketOf } from '../shared/markets.ts';
import { freshness } from '../shared/freshness.ts';

test('an NSE holiday reads as closed', () => {
  const noon = (day: string) => Date.parse(`${day}T06:30:00Z`) / 1000;
  const five = (t: number) => [{ time: t - 300, open: 1, high: 1, low: 1, close: 1, volume: 0 }];
  assert.equal(freshness(five(noon('2027-01-26')), 'IN', noon('2027-01-26')), 'closed');
  assert.equal(freshness(five(noon('2027-01-27')), 'IN', noon('2027-01-27')), 'live');
  const ny = (day: string) => Date.parse(`${day}T16:00:00Z`) / 1000;
  assert.equal(freshness(five(ny('2027-01-18')), 'US', ny('2027-01-18')), 'closed');
  assert.equal(freshness(five(ny('2027-01-19')), 'US', ny('2027-01-19')), 'live');
});
