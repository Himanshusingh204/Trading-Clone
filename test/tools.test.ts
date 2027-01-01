import test from 'node:test';
import assert from 'node:assert/strict';
import { cci, mfi, obv, parabolicSar, pivots, previousDay, sma, williamsR } from '../shared/indicators.ts';
import { distanceToLine, extensionLevels } from '../shared/draw.ts';
import { keyStats } from '../shared/stats.ts';
import { formatSpan, formatWhen, session } from '../shared/time.ts';
import type { Candle } from '../shared/types.ts';

const utc = (...d: [number, number, number, number?, number?]) => Date.UTC(...d) / 1000;
const bar = (time: number, close: number, volume = 10): Candle => ({ time, open: close, high: close + 1, low: close - 1, close, volume });

test('old times show their year, so they cannot pass for new ones', () => {
  const now = utc(2027, 0, 1, 12);
  assert.equal(formatWhen(utc(2027, 0, 1, 10), 'Asia/Kolkata', now), 'Today 15:30');
  assert.equal(formatWhen(utc(2026, 11, 31, 4), 'Asia/Kolkata', now), 'Yesterday 09:30');
  assert.equal(formatWhen(utc(2026, 10, 11, 7, 30), 'Asia/Kolkata', now), 'Wed 11 Nov 2026, 13:00');
  assert.equal(formatWhen(utc(2027, 0, 1, 10), 'UTC', utc(2027, 2, 1)), 'Fri 1 Jan, 10:00');
});

test('old times follow the summer time of their own date', () => {
  const now = utc(2027, 0, 5);
  assert.match(formatWhen(utc(2026, 6, 1, 14), 'America/New_York', now), /10:00$/);
  assert.match(formatWhen(utc(2026, 11, 1, 14), 'America/New_York', now), /09:00$/);
});

test('a closed market says when it next opens, past weekends and holidays', () => {
  // Fri 1 Jan 2027 18:00 IST: next open is Mon 4 Jan 09:15 IST.
  assert.deepEqual(session('IN', utc(2027, 0, 1, 12, 30)), { open: false, changesAt: utc(2027, 0, 4, 3, 45) });
  // 1 Jan is a US holiday, so Thursday evening skips to Monday.
  assert.deepEqual(session('US', utc(2027, 0, 1, 15)), { open: false, changesAt: utc(2027, 0, 4, 14, 30) });
  assert.deepEqual(session('IN', utc(2027, 0, 4, 5)), { open: true, changesAt: utc(2027, 0, 4, 10) });
  assert.deepEqual(session('GL', utc(2027, 0, 2)), { open: true, changesAt: null });
});

test('spans read the same at any size', () => {
  assert.deepEqual([formatSpan(249), formatSpan(7500), formatSpan(200_000)], ['4m 09s', '2h 05m', '2d 7h']);
});

test('key figures cover the latest session and compare with the one before', () => {
  const dayOne = utc(2027, 0, 4, 4);
  const dayTwo = utc(2027, 0, 5, 4);
  const s = keyStats({ market: 'IN', five: [bar(dayOne, 100), bar(dayTwo, 110), bar(dayTwo + 300, 105)], hour: [bar(dayOne, 100), bar(dayTwo, 110)] })!;
  assert.deepEqual([s.open, s.high, s.low, s.prevClose, s.volume, s.yearHigh, s.yearLow], [110, 111, 104, 100, 20, 111, 99]);
});

test('indicators give their known values on simple series', () => {
  assert.deepEqual(sma([1, 2, 3, 4], 2).slice(1), [1.5, 2.5, 3.5]);
  const rising = Array.from({ length: 30 }, (_, i) => bar(i * 300, 100 + i));
  assert.equal(obv(rising).at(-1), 290);
  assert.equal(mfi(rising).at(-1), 100);
  assert.ok(cci(rising).at(-1)! > 100);
  assert.ok(williamsR(rising).at(-1)! > -10);
  const sar = parabolicSar(rising);
  assert.equal(sar.dir.at(-1), 1);
  assert.ok(sar.line.at(-1)! < rising.at(-1)!.low);
  assert.deepEqual(pivots({ high: 110, low: 90, close: 100 }), { r2: 120, r1: 110, p: 100, s1: 90, s2: 80 });
  assert.deepEqual(previousDay([bar(utc(2027, 0, 4, 4), 100), bar(utc(2027, 0, 5, 4), 200)], 'IN'), { high: 101, low: 99, close: 100 });
});

test('a click near a drawing finds it, and extensions are measured from the pullback', () => {
  assert.equal(distanceToLine(5, 3, 0, 0, 10, 0), 3);
  assert.equal(distanceToLine(-3, 4, 0, 0, 10, 0), 5);
  assert.deepEqual(extensionLevels(100, 110, 104).filter((l) => l.ratio === 0 || l.ratio === 1).map((l) => l.price), [104, 114]);
});
