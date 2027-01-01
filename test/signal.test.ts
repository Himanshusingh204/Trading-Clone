import assert from 'node:assert/strict';
import { test } from 'node:test';
import { longestLosingRun, simulate, tradesCsv, type Trade } from '../shared/backtest.ts';
import { MIN_MOVEMENT, biasReader } from '../shared/bias.ts';
import { demoCandles } from '../shared/demo.ts';
import { efficiency } from '../shared/indicators.ts';
import { settle, type PaperTrade } from '../shared/journal.ts';
import { steps } from '../shared/planner.ts';
import { closeTime, closedOnly, resample } from '../shared/resample.ts';
import { EXITS, analyze, backtest } from '../shared/signal.ts';
import type { Candle } from '../shared/types.ts';

/** 2026-03-02 00:00 UTC, on the round-the-clock market so every hour counts. */
const START = Date.UTC(2026, 2, 2) / 1000;
/** Hourly candles that follow `price`, with swing points every few candles. */
const hours = (n: number, price: (i: number) => number): Candle[] => Array.from({ length: n }, (_, i) => {
  const open = price(i), close = price(i + 1);
  return { time: START + i * 3600, open, high: Math.max(open, close) + 0.2, low: Math.min(open, close) - 0.2, close, volume: 1 };
});
/** Slow pullbacks, so both 1h and 4h have swing points to break. */
const wave = (i: number) => 25 * Math.sin(i / 12);
const view = (hour: Candle[]) => biasReader({ hour, five: [] }, 'GL')(START + hour.length * 3600);

test('a steady climb allows only buys, a steady fall only sells', () => {
  const up = view(hours(390, (i) => 100 + i + wave(i)));
  assert.deepEqual([up.side, up.state], ['long', 'trend']);
  assert.equal(view(hours(390, (i) => 900 - i - wave(i))).side, 'short');
});

test('a market going back and forth gives no direction at all', () => {
  const flat = view(hours(400, (i) => 100 + 3 * Math.sin(i * 1.3)));
  assert.equal(flat.side, null);
  assert.equal(flat.state, 'sideways');
  assert.ok(flat.movement < MIN_MOVEMENT);
  assert.match(flat.reason, /No entry/);
});

test('too little history is said, not guessed', () => {
  assert.equal(view(hours(20, (i) => 100 + i)).state, 'no history');
});

test('movement is 1 for a straight line and 0 for a round trip', () => {
  const line = Array.from({ length: 21 }, (_, i) => i);
  assert.equal(efficiency(line).at(-1), 1);
  assert.equal(efficiency(line.map((i) => i % 2)).at(-1), 0);
});

const path = (candles: [high: number, low: number, close?: number][], exit: { first?: { at: number; size: number } } = EXITS.half) => {
  const bar = (i: number, high: number, low: number, close = 100) => ({ time: i * 900, open: 100, high, low, close, volume: 1 });
  return simulate([bar(0, 100, 100), ...candles.map(([h, l, c], i) => bar(i + 1, h, l, c))], [{ side: 'long', stopDist: 10, rr: 3, first: exit.first }], 0)[0];
};

test('half is closed at target 1 and the rest at entry, target or day end', () => {
  const back = path([[106, 100.5], [101, 99]]);
  assert.deepEqual([back.reason, back.r], ['half, then entry', 0.25]);
  const full = path([[106, 100.5], [131, 101]]);
  assert.deepEqual([full.reason, full.r], ['target', EXITS.half.fullR]);
  // Both targets inside one candle.
  assert.equal(path([[131, 100.5]]).r, EXITS.half.fullR);
  // Closed by time at 104: half made 0.5R, half made 0.4R.
  assert.ok(Math.abs(path([[106, 100.5], [105, 101, 104]]).r - 0.45) < 1e-9);
});

test('the stop is assumed first when one candle touches the stop and target 1', () => {
  const t = path([[106, 89]]);
  assert.deepEqual([t.reason, t.r], ['stop', -1]);
});

const feeds = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((seed) => {
  const long = demoCandles(seed, 'US', 5, 250);
  return { five: long.slice(-60 * 78), hour: resample(long, 60, 'US') };
});

test('every filtered entry goes with the 4h and 1h direction and leaves room for fees', () => {
  let seen = 0;
  for (const feed of feeds) {
    const biasAt = biasReader(feed, 'US');
    for (const e of analyze(feed, 'US', feed.five.at(-1)!.time + 3600, { costPct: 0.05 }).past) {
      seen++;
      assert.equal(e.side, biasAt(closeTime(e as unknown as Candle, 15, 'US')).side);
      assert.ok(0.0005 * e.plan.entry <= 0.15 * Math.abs(e.plan.entry - e.plan.stop) + 1e-9);
    }
  }
  assert.ok(seen > 0);
});

test('the checks only remove trades', () => {
  const count = (filtered: boolean) => feeds.reduce((n, f) => n + backtest(f, 'US', 0.05, { filtered }).trades.length, 0);
  assert.ok(count(true) < count(false));
});

test('the live call and the back-test agree at the moment of every entry', () => {
  const feed = feeds.find((f) => analyze(f, 'US', f.five.at(-1)!.time + 3600, { costPct: 0.05 }).past.length)!;
  const entry = analyze(feed, 'US', feed.five.at(-1)!.time + 3600, { costPct: 0.05 }).past[0];
  const now = closeTime(entry as unknown as Candle, 15, 'US');
  const then = { five: closedOnly(feed.five, 5, 'US', now), hour: closedOnly(feed.hour, 60, 'US', now) };
  const live = analyze(then, 'US', now, { costPct: 0.05 });
  assert.equal(live.side, entry.side);
  assert.deepEqual(live.plan, entry.plan);
  assert.ok(steps(live).every((s) => s.ok));
});

test('without a direction nothing is offered, not even levels to wait for', () => {
  const hour = hours(400, (i) => 100 + 3 * Math.sin(i * 1.3));
  const five = hour.slice(-100).flatMap((b) => Array.from({ length: 12 }, (_, k) => ({ ...b, time: b.time + k * 300 })));
  const a = analyze({ hour, five }, 'GL', START + 400 * 3600);
  assert.deepEqual([a.side, a.plan, a.waiting], [null, null, []]);
  assert.equal(steps(a).at(-2)!.ok, false);
});

test('a paper trade with one share moves the stop at target 1 without closing half', () => {
  const OPEN = Date.UTC(2026, 2, 2, 3, 45) / 1000;
  const at = (i: number, high: number, low: number): Candle => ({ time: OPEN + i * 300, open: 100, high, low, close: 100, volume: 1 });
  const trade: PaperTrade = { id: '1', symbol: 'X.NS', market: 'IN', side: 'long', openedAt: OPEN + 60, plannedEntry: 100, stopDist: 2, rr: 3, qty: 1, costPct: 0, first: { at: 0.5, size: 0 } };
  const bars = [at(0, 100, 100), at(1, 101.5, 99.5), at(2, 101, 99)];
  assert.deepEqual([settle(trade, bars, OPEN + 900).reason, settle(trade, bars, OPEN + 900).r], ['breakeven', 0]);
  assert.equal(settle({ ...trade, qty: 2, first: { at: 0.5, size: 0.5 } }, bars, OPEN + 900).r, 0.25);
});

test('both exit plans take the same entries and stops; only the targets differ', () => {
  for (const feed of feeds) {
    const now = feed.five.at(-1)!.time + 3600;
    const [half, full] = (['half', 'full'] as const).map((exit) => analyze(feed, 'US', now, { exit, costPct: 0.05 }).past);
    assert.deepEqual(half.map((e) => [e.time, e.side, e.plan.entry, e.plan.stop, e.plan.target2]), full.map((e) => [e.time, e.side, e.plan.entry, e.plan.stop, e.plan.target2]));
    assert.ok(full.every((e) => !e.plan.half && e.plan.target1 === e.plan.target2));
    assert.ok(backtest(feed, 'US', 0.05, { exit: 'full' }).trades.every((t) => t.reason !== 'half, then entry' && t.reason !== 'breakeven'));
  }
});

test('holding for 1:3 keeps the stop in place and earns the full 3R', () => {
  const held = EXITS.full;
  assert.deepEqual([path([[106, 100.5], [101, 99], [131, 101]], held).reason, path([[106, 100.5], [101, 99], [131, 101]], held).r], ['target', 3]);
});

test('every trade carries its stop, target, rule and early exit, and the chart draws the tested trades', () => {
  let halves = 0;
  for (const feed of feeds) {
    const tested = backtest(feed, 'US', 0.05);
    for (const t of tested.trades) {
      const risk = t.entry - t.stop;
      assert.ok(t.side === 'long' ? risk > 0 : risk < 0);
      assert.ok(Math.abs(t.target - (t.entry + 3 * risk)) < 1e-6);
      assert.ok(t.rule);
      if (t.first) {
        halves++;
        assert.ok(Math.abs(t.first.price - (t.entry + risk / 2)) < 1e-6);
        assert.ok(t.first.time >= t.entryTime && t.first.time <= t.exitTime);
      } else assert.notEqual(t.reason, 'half, then entry');
    }
    // After the last candle closes, the live view and the back-test hold the same trades.
    assert.deepEqual(analyze(feed, 'US', feed.five.at(-1)!.time + 3600, { costPct: 0.05 }).trades, tested.trades);
  }
  assert.ok(halves > 0);
});

test('every entry the rules found is counted once: traded, skipped or too busy', () => {
  for (const feed of feeds) {
    const open = backtest(feed, 'US', 0.05, { filtered: false });
    const checked = backtest(feed, 'US', 0.05);
    const skipped = Object.values(checked.skipped).reduce((a, b) => a + b, 0);
    assert.equal(checked.trades.length + checked.busy + skipped, open.trades.length + open.busy);
    assert.equal(Object.values(open.skipped).reduce((a, b) => a + b, 0), 0);
  }
});

test('the losing run and the trade file describe the trades', () => {
  const t = (pct: number): Trade => ({ side: 'long', entryTime: 0, exitTime: 900, entry: 100, exit: 99, stop: 98, target: 106, pct, r: pct, reason: 'half, then entry', rule: 'ob' });
  assert.equal(longestLosingRun([t(1), t(-1), t(-1), t(1), t(-1)]), 2);
  const [head, row] = tradesCsv('TCS.NS', [t(-1)]).split('\r\n');
  // The ending holds a comma, so it is quoted.
  assert.equal(row.match(/"[^"]*"|[^,]+|(?<=,)(?=,)/g)!.length, head.split(',').length);
});
