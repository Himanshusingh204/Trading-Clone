import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simulate, tradesCsv, type Trade } from '../shared/backtest.ts';
import { demoCandles } from '../shared/demo.ts';
import { explain } from '../shared/explain.ts';
import { money } from '../shared/markets.ts';
import { steps } from '../shared/planner.ts';
import { closeTime, closedOnly, resample } from '../shared/resample.ts';
import { reversal } from '../shared/reversal.ts';
import { analyze, backtest } from '../shared/signal.ts';
import type { Candle } from '../shared/types.ts';

const bar = (i: number, open: number, high: number, low: number, close: number): Candle => ({ time: i * 900, open, high, low, close, volume: 1 });
/** A long fall that breaks an early low, then a small bounce and a poke under the last low. */
function fallAndTurn() {
  const early = [209, 208, 207, 206, 205, 206, 207, 208, 207, 206, 205, 204, 203, 202, 201];
  const closes = [...early, ...Array.from({ length: 70 }, (_, i) => 200 - i)];
  const bars = closes.map((close, i) => { const open = closes[i - 1] ?? 210; return bar(i, open, Math.max(open, close) + 0.5, Math.min(open, close) - 0.5, close); });
  const add = (open: number, high: number, low: number, close: number) => bars.push(bar(bars.length, open, high, low, close));
  add(130, 130.5, 127, 128); // the swing low: 127
  for (const c of [129, 130, 131]) add(c - 1, c + 0.5, c - 1.5, c);
  add(131, 133, 130, 131); // the swing high: 133
  for (const c of [130, 129, 128.5]) add(c + 1, c + 1.5, c - 0.5, c);
  add(128, 129, 125, 128.8); // pokes under 127 and closes back above it
  add(129, 131, 128.5, 130.5);
  return { bars, add };
}

test('a reversal needs the poke, a stretched move and a close beyond the last swing point', () => {
  const { bars, add } = fallAndTurn();
  const before = reversal(bars);
  assert.equal(before.orders.filter(Boolean).length, 0);
  assert.deepEqual([before.forming?.side, before.forming?.level, before.forming?.tip, before.forming?.needs, before.forming?.stretched], ['long', 127, 125, 133, true]);
  add(130.5, 135, 130, 134.5);
  const after = reversal(bars);
  const order = after.orders.at(-1)!;
  assert.equal(order.side, 'long');
  assert.ok(order.stop < 125, 'the stop is beyond the tip');
  const [turn] = after.turns;
  assert.deepEqual([turn.side, turn.tip, turn.broke, turn.confirmed], ['long', 125, 133, bars.at(-1)!.time]);
  assert.equal(after.forming, null);
});

test('a falling market without a break the other way gives nothing', () => {
  const { bars } = fallAndTurn();
  for (let i = 0; i < 12; i++) bars.push(bar(bars.length, 130 - i, 130.5 - i, 128.5 - i, 129 - i));
  assert.equal(reversal(bars).turns.length, 0);
});

const feeds = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((seed) => {
  const long = demoCandles(seed, 'US', 5, 250);
  return { five: long.slice(-60 * 78), hour: resample(long, 60, 'US') };
});

test('reversals never change when later candles are added', () => {
  let seen = 0;
  for (const seed of ['R1', 'R2', 'R3', 'R4']) {
    const bars = demoCandles(seed, 'US', 15, 120);
    const full = reversal(bars);
    for (const share of [0.4, 0.7]) {
      const cut = Math.floor(bars.length * share);
      const part = reversal(bars.slice(0, cut));
      assert.deepEqual(part.orders, full.orders.slice(0, cut));
      assert.deepEqual(part.turns, full.turns.filter((t) => t.confirmed <= bars[cut - 1].time));
    }
    seen += full.turns.length;
  }
  assert.ok(seen > 0);
});

test('the live call and the back-test agree for reversals, whatever 4h and 1h say', () => {
  let checked = 0;
  for (const feed of feeds) {
    const all = analyze(feed, 'US', feed.five.at(-1)!.time + 3600, { rule: 'reversal', costPct: 0.05 });
    assert.deepEqual(all.trades, backtest(feed, 'US', 0.05, { rule: 'reversal' }).trades);
    for (const entry of all.past.slice(0, 2)) {
      const now = closeTime(entry as unknown as Candle, 15, 'US');
      const live = analyze({ five: closedOnly(feed.five, 5, 'US', now), hour: closedOnly(feed.hour, 60, 'US', now) }, 'US', now, { rule: 'reversal', costPct: 0.05 });
      assert.deepEqual([live.side, live.rule, live.plan], [entry.side, 'reversal', entry.plan]);
      assert.ok(steps(live).every((s) => s.ok));
      checked++;
    }
  }
  assert.ok(checked > 0);
});

test('the reversal rule stays out of "All SMC rules"', () => {
  for (const feed of feeds) assert.ok(backtest(feed, 'US', 0.05).trades.every((t) => t.rule !== 'reversal'));
});

test('every trade explains its entry, its stop and its end with its own numbers', () => {
  const endings = new Set<string>();
  for (const feed of feeds) for (const rule of ['all', 'reversal'] as const) for (const exit of ['half', 'full'] as const) {
    for (const t of backtest(feed, 'US', 0.05, { rule, exit }).trades) {
      const { entry, stop, end } = explain(t, money);
      const text = [...entry, stop, end].join(' ');
      assert.ok(!/undefined|NaN|null/.test(text), text);
      assert.ok(entry.length >= 4 && entry.at(-1)!.includes(money(t.entry)) && stop.includes(money(t.stop)));
      assert.equal(/only a Buy was allowed/.test(text), rule === 'all' && t.side === 'long');
      assert.equal(end.includes('Half was closed'), !!t.first);
      // The level it names is the one price reacted to, and it was there before the signal.
      assert.ok(t.why!.level.from < t.why!.signal && t.why!.signal < t.entryTime);
      endings.add(t.reason);
    }
  }
  assert.ok(endings.size >= 4);
});

test('a loss beyond the stop is explained, and the file keeps the reasons in one column', () => {
  const t = simulate([bar(0, 100, 100, 100, 100), bar(1, 100, 101, 99, 100), bar(2, 90, 91, 89, 90)], [{ side: 'long', stopDist: 5, rr: 3, rule: 'ob' }], 0)[0];
  assert.match(explain(t, money).end, /opened beyond the stop/);
  const [head, row] = tradesCsv('X', [t as Trade], () => 'It said "buy", then fell.').split('\r\n');
  assert.ok(head.endsWith(',why') && row.endsWith('"It said ""buy"", then fell."'));
});

test('small prices keep the decimals that matter', () => {
  assert.deepEqual([money(0.15432), money(5.1234), money(1234.5)], ['0.15432', '5.1234', '1,234.50']);
});
