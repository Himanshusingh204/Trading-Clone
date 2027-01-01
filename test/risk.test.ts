import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { groupOf, refusal, standing, type Position } from '../shared/risk.ts';
import { DAYS_NEEDED, FROZEN, allowed, deepestFall, judge, margin, type Ledger, type Recorded } from '../shared/proof.ts';
import { unlessLate, type Analysis } from '../shared/signal.ts';
import { add, createRecorder } from '../server/recorder.ts';
import { demoCandles } from '../shared/demo.ts';
import { resample } from '../shared/resample.ts';
import type { SymbolData } from '../shared/types.ts';

/** Wednesday 4 March 2026, 11:00 in India. */
const NOW = Date.UTC(2026, 2, 4, 5, 30) / 1000;
const pos = (symbol: string, more: Partial<Position> = {}): Position => ({ symbol, market: 'IN', side: 'long', riskPct: 0.5, ...more });
const lost = (r: number, daysAgo = 0) => pos('X.NS', { closedAt: NOW - 600 - daysAgo * 86400, r });

test('a practice trade is refused once a risk limit is reached', () => {
  const next = pos('RELIANCE.NS');
  assert.equal(refusal([], next, NOW), null);
  const three = [pos('TCS.NS'), pos('SUNPHARMA.NS'), pos('ITC.NS')];
  assert.equal(refusal(three.slice(1), next, NOW), null);
  assert.match(refusal(three, next, NOW)!, /3 trades open/);
  assert.match(refusal([pos('ONGC.NS')], next, NOW)!, /same group \(Energy\)/);
  assert.equal(refusal([pos('ONGC.NS', { side: 'short' })], next, NOW), null, 'the other direction is fine');
  assert.match(refusal([pos('RELIANCE.NS', { side: 'short' })], next, NOW)!, /already has/);
  assert.match(refusal([pos('TCS.NS', { riskPct: 1.2 })], next, NOW)!, /1\.7% of your capital/);
});

test('the day and week limits count open losses but not open gains', () => {
  const next = pos('RELIANCE.NS');
  assert.equal(refusal([lost(-1.5)], next, NOW), null);
  assert.match(refusal([lost(-1.5), pos('TCS.NS', { r: -0.6 })], next, NOW)!, /2\.1R today/);
  assert.match(refusal([lost(-2), pos('TCS.NS', { r: 2 })], next, NOW)!, /2\.0R today/);
  assert.equal(refusal([lost(-2, 1)], next, NOW), null, 'yesterday is over');
  assert.match(refusal([lost(-2.5, 1), lost(-2.5, 2)], next, NOW)!, /5\.0R this week/);
  assert.equal(refusal([lost(-2.5, 3), lost(-2.5, 4)], next, NOW), null, 'the week starts on Monday');
  assert.equal(standing([pos('TCS.NS'), pos('ITC.NS')], 'IN', NOW).openRisk, 1);
});

test('coins are one group and unknown names stand alone', () => {
  assert.equal(groupOf('BTC-USD'), groupOf('PEPE-USD'));
  assert.notEqual(groupOf('ABC.NS'), groupOf('XYZ.NS'));
});

test('a signal that price has run away from is no longer a signal', () => {
  const a = { side: 'long', plan: { side: 'long', entry: 100, stop: 98, target1: 101, target2: 106 }, rule: 'ob', reason: 'x' } as Analysis;
  assert.equal(unlessLate(a, 100.4).side, 'long');
  const late = unlessLate(a, 101);
  assert.deepEqual([late.side, late.plan, late.rule], [null, null, null]);
  assert.match(late.reason, /Buy signal came.*0\.5R/);
  assert.equal(unlessLate(a, 99.2).side, null, 'towards the stop counts too');
});

const made = (day: number, r: number, symbol = 'TCS.NS', hour = 0): Recorded => ({ symbol, side: 'long', entryTime: NOW + day * 86400 + hour * 3600, exitTime: NOW + day * 86400 + hour * 3600 + 1800, entry: 100, stop: 99, r });
const ledger = (trades: Recorded[], days = DAYS_NEEDED): Ledger => ({ version: 1, start: NOW, updated: NOW, failed: [], half: trades, full: trades, days: Array.from({ length: days }, (_, i) => 20516 + i) });

test('the gates pass a steady winner and fail luck', () => {
  const steady = judge(ledger(Array.from({ length: 120 }, (_, i) => made(i, i % 3 ? 0.9 : -1))), 'full');
  assert.deepEqual([steady.ready, steady.gates.map((g) => g.pass)], [true, [true, true, true, true]]);
  const oneDay = judge(ledger(Array.from({ length: 120 }, (_, i) => made(i, i < 5 ? 30 : -0.1))), 'full');
  assert.equal(oneDay.gates[2].pass, false);
  const none = judge(ledger([], 0), 'half');
  assert.equal(none.ready || none.gates.some((g) => g.pass), false);
});

test('trades of one day widen the margin, and the fall follows closing order', () => {
  const together = Array.from({ length: 40 }, (_, i) => made(Math.floor(i / 10), Math.floor(i / 10) % 2 ? 1 : -1));
  const apart = Array.from({ length: 40 }, (_, i) => made(i, i % 2 ? 1 : -1));
  assert.ok(margin(together) > 2 * margin(apart));
  assert.equal(deepestFall([made(0, 2), made(1, -1), made(2, -2), made(3, 4)]), 3);
});

test('the risk rules thin out a crowded day', () => {
  const crowd = ['TCS.NS', 'INFY.NS', 'RELIANCE.NS', 'ITC.NS', 'CIPLA.NS'].map((s) => made(0, 1, s));
  assert.deepEqual(allowed(crowd).length, 3);
});

const demo = (symbol: string): SymbolData => {
  const end = Date.UTC(2026, 2, 27) / 1000;
  const five = demoCandles(symbol, 'IN', 5, 250, end);
  return { symbol, name: symbol, market: 'IN', source: 'demo', asOf: end, five, hour: resample(five, 60, 'IN') };
};

test('recording twice adds nothing twice, and only trades after the start count', () => {
  const data = demo('TCS.NS');
  const empty = (start: number): Ledger => ({ version: 1, start, updated: 0, days: [], failed: [], half: [], full: [] });
  const start = data.five[Math.floor(data.five.length / 2)].time;
  const cut = data.five[Math.floor(data.five.length * 0.75)].time;
  const l = empty(start);
  add(l, { ...data, five: data.five.filter((b) => b.time < cut), hour: data.hour.filter((b) => b.time < cut - 3600) }, cut);
  add(l, data, data.asOf);
  const before = l.full.length;
  add(l, data, data.asOf);
  assert.equal(l.full.length, before);
  assert.ok(l.half.concat(l.full).every((t) => t.entryTime >= start));
  const whole = empty(start);
  add(whole, data, data.asOf);
  assert.ok(whole.full.length > 0, 'the made-up prices must give trades');
  assert.deepEqual(l.full, whole.full, 'in two steps or one, the record is the same');
});

test('the recorder keeps a damaged file, and a total failure is not an update', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sangam-rec-'));
  const file = join(dir, 'sub', 'long-test.json');
  const broken = createRecorder(file, async () => { throw new Error('offline'); }, 0);
  const result = await broken.update();
  assert.deepEqual([result.failed.length, result.updated], [FROZEN.symbols.length, 0]);
  await writeFile(file, '{"version":1,');
  await assert.rejects(broken.update(), /damaged/);
  assert.equal(await readFile(file, 'utf8'), '{"version":1,');
});
