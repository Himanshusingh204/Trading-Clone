import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simulate } from '../shared/backtest.ts';
import { demoCandles } from '../shared/demo.ts';
import { fillTime } from '../shared/draw.ts';
import { picture, smc } from '../shared/smc.ts';
import type { Candle } from '../shared/types.ts';

const bar = (i: number, open: number, high: number, low: number, close: number) => ({ time: i * 900, open, high, low, close, volume: 1 });
const lead = (bars: ReturnType<typeof bar>[]) => [...flat(0, 20), ...bars.map((b) => ({ ...b, time: b.time + 20 * 900 }))];
const flat = (from: number, n: number) => Array.from({ length: n }, (_, k) => bar(from + k, 100, 101, 99, 100));

test('a sweep buys only when price pokes below a swing low and closes back above it', () => {
  const bars = lead([...flat(0, 5), bar(5, 100, 100, 95, 99), ...flat(6, 5), bar(11, 96, 100, 94, 99)]);
  const { orders } = smc(bars, 'sweep');
  const order = orders.at(-1)!;
  assert.equal(order.side, 'long');
  assert.ok(order.stop < 94);
  assert.equal(orders.filter(Boolean).length, 1);
});

test('an order block is kept after a break of structure and gives a buy on the retest', () => {
  const bars = lead([
    ...flat(0, 5), bar(5, 100, 106, 99, 100), ...flat(6, 4),
    bar(10, 101, 102, 98, 99), // last down candle: the order block
    bar(11, 99, 110, 99, 109), // closes above the swing high at 106
    bar(12, 109, 111, 108, 110),
  ]);
  assert.deepEqual(smc(bars, 'ob').zones.map((z) => [z.side, z.low, z.high]), [['long', 98, 102]]);
  const back = smc([...bars, bar(33, 101, 105, 100, 104)], 'ob').orders.at(-1)!;
  assert.equal(back.side, 'long');
  assert.ok(back.stop < 98);
});

test('signals never change when later candles are added', () => {
  let x = 100;
  const bars = Array.from({ length: 400 }, (_, i) => {
    const open = x;
    x += Math.sin(i * 7.3) * 2 + Math.cos(i * 1.9);
    return bar(i, open, Math.max(open, x) + 1, Math.min(open, x) - 1, x);
  });
  for (const id of ['ob', 'fvg', 'sweep'] as const) assert.deepEqual(smc(bars.slice(0, 250), id).orders, smc(bars, id).orders.slice(0, 250));
});

test('size 0 only moves the stop to entry, as older paper trades did at 1R', () => {
  const run = (path: [number, number][]) => {
    const bars = [bar(0, 100, 100, 100, 100), bar(1, 100, 101, 99, 100), ...path.map(([h, l], i) => bar(2 + i, 100, h, l, 100))];
    return simulate(bars, [{ side: 'long', stopDist: 5, rr: 3, first: { at: 1, size: 0 } }], 0)[0];
  };
  assert.deepEqual([run([[106, 101], [103, 99]]).reason, run([[106, 101], [103, 99]]).r], ['breakeven', 0]);
  assert.deepEqual([run([[106, 101], [116, 104]]).reason, run([[106, 101], [116, 104]]).r], ['target', 3]);
  assert.equal(run([[103, 94]]).reason, 'stop');
});

test('the picture never uses later candles: what was drawn stays drawn', () => {
  const bars = demoCandles('MAP', 'US', 15, 30);
  const full = picture(bars, 'all');
  const cutAt = Math.floor(bars.length * 0.7);
  const now = bars[cutAt - 1].time;
  const part = picture(bars.slice(0, cutAt), 'all');
  assert.ok(part.zones.length && part.breaks.length && part.sweeps.length);
  assert.deepEqual(part.breaks, full.breaks.filter((b) => b.to <= now));
  assert.deepEqual(part.sweeps, full.sweeps.filter((s) => s.to <= now));
  for (const z of part.zones) {
    const later = full.zones.find((f) => f.kind === z.kind && f.side === z.side && f.from === z.from)!;
    assert.deepEqual([later.low, later.high], [z.low, z.high]);
    if (z.to !== null) assert.equal(later.to, z.to);
  }
  // At most one open zone per side and rule, as the rules remember only the newest.
  for (const kind of ['ob', 'fvg']) for (const side of ['long', 'short']) assert.ok(full.zones.filter((z) => z.kind === kind && z.side === side && z.to === null).length <= 1);
});

test('a fill from a 15m candle lands on the right candle of any chart', () => {
  const at = (time: number, low: number, high: number): Candle => ({ time, open: low, close: high, low, high, volume: 1 });
  const five = [at(0, 1, 2), at(300, 2, 5), at(600, 4, 9), at(900, 8, 9)];
  assert.equal(fillTime(five, 0, 4.5), 300);
  assert.equal(fillTime(five, 0, null), 600);
  assert.equal(fillTime([at(0, 1, 9), at(3600, 1, 9)], 1800, 5), 0);
});
