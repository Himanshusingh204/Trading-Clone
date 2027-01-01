import test from 'node:test';
import assert from 'node:assert/strict';
import { freshness, asOfTime } from '../shared/freshness.ts';
import { habits, settle, journalStats, type PaperTrade } from '../shared/journal.ts';
import type { Candle } from '../shared/types.ts';

/** Monday 2026-03-02 09:15 IST */
const OPEN = Date.UTC(2026, 2, 2, 3, 45) / 1000;
const at = (i: number, o: number, h: number, l: number, c: number): Candle =>
  ({ time: OPEN + i * 300, open: o, high: h, low: l, close: c, volume: 1 });
/** A bar from before the trade was opened, as real history always has. */
const before = at(0, 90, 90, 90, 90);
const trade: PaperTrade = {
  id: '1', symbol: 'X.NS', market: 'IN', side: 'long', openedAt: OPEN + 60,
  plannedEntry: 100, stopDist: 2, rr: 1.5, qty: 10, costPct: 0,
};

test('a bar is live only in session with a recent quote', () => {
  const bars = [at(0, 1, 1, 1, 1)];
  assert.equal(freshness(bars, 'IN', OPEN + 600), 'live');
  assert.equal(freshness(bars, 'IN', OPEN + 25 * 60), 'stale', 'more than one 15m candle old');
  assert.equal(freshness(bars, 'IN', OPEN + 3 * 3600), 'stale');
  assert.equal(freshness(bars, 'IN', OPEN + 12 * 3600), 'closed');
  assert.equal(freshness(bars, 'IN', OPEN + 5 * 86400), 'closed'); // Saturday
  assert.equal(freshness([], 'IN', OPEN + 600), 'stale');
});

test('analysis time never runs ahead of the provider quote', () => {
  assert.equal(asOfTime(1000, 900), 900);
  assert.equal(asOfTime(1000, undefined), 1000);
  assert.equal(asOfTime(1000, 2000), 1000);
});

test('a paper trade waits until a bar starts after it was opened', () => {
  assert.equal(settle(trade, [at(0, 100, 101, 99, 100)], OPEN + 300).status, 'pending');
});

test('it fills at the next bar open and tracks the open result', () => {
  const r = settle(trade, [at(0, 90, 90, 90, 90), at(1, 101, 102, 100, 102)], OPEN + 600);
  assert.equal(r.status, 'open');
  assert.equal(r.entry, 101);
  assert.equal(r.exit, 102);
});

test('stop and target close it, stop first when both are touched', () => {
  const both = settle(trade, [before, at(1, 100, 110, 90, 100)], OPEN + 600);
  assert.equal(both.status, 'closed');
  assert.equal(both.reason, 'stop');
  assert.equal(both.exit, 98);
  const win = settle(trade, [before, at(1, 100, 104, 99, 103)], OPEN + 600);
  assert.equal(win.reason, 'target');
  assert.equal(win.r, 1.5);
});

test('it is squared off on the last bar of the session', () => {
  const r = settle(trade, [before, at(1, 100, 101, 99, 100), at(74, 100, 101, 99, 101)], OPEN + 8 * 3600);
  assert.equal(r.reason, 'day end');
  assert.equal(r.exit, 101);
});

test('an unfinished candle is ignored', () => {
  assert.equal(settle(trade, [before, at(1, 100, 110, 100, 105)], OPEN + 400).status, 'pending');
});

test('no fill is invented when history starts after the trade was opened', () => {
  assert.equal(settle(trade, [at(5, 100, 110, 90, 100)], OPEN + 3600).status, 'pending');
});

test('a trade opened into the last bar never fills and is not counted', () => {
  const r = settle({ ...trade, openedAt: OPEN + 73 * 300 + 60 }, [at(0, 1, 1, 1, 1), at(74, 100, 101, 99, 100)], OPEN + 8 * 3600);
  assert.equal(r.status, 'closed');
  assert.equal(journalStats([r]).closed, 0);
});

test('stats and the daily loss stop', () => {
  const lose = settle(trade, [before, at(1, 100, 100, 90, 95)], OPEN + 600);
  const stats = journalStats([lose, lose]);
  assert.equal(stats.closed, 2);
  assert.equal(stats.winRate, 0);
  assert.equal(stats.totalR, -2);
  assert.equal(stats.margin.toFixed(1), '2.2');
});

test('habits count reviewed trades and what each mistake cost', () => {
  const done = { ...trade, status: 'closed' as const, entry: 100, exit: 98, exitTime: OPEN, pct: -2, r: -1 };
  const h = habits([done, { ...done, followed: true }, { ...done, followed: false, mistake: 'big', r: -2 }, { ...done, followed: false, mistake: 'big' }]);
  assert.deepEqual([h.toReview, h.reviewed, h.followed], [1, 3, 1]);
  assert.deepEqual(h.mistakes, [{ id: 'big', count: 2, r: -3 }]);
});
