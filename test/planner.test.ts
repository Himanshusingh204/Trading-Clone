import test from 'node:test';
import assert from 'node:assert/strict';
import { bollinger, macd, vwap } from '../shared/indicators.ts';
import { makePlan } from '../shared/signal.ts';
import { alertHit, fibLevels, checkAiPlan, halfOf, reviewPlan, scenarios } from '../shared/planner.ts';
import { PROMPTS, buildPrompt } from '../shared/prompt.ts';

const bar = (time: number, close: number, volume = 10) => ({ time, open: close, high: close, low: close, close, volume });

test('bollinger bands of a flat series sit on the price', () => {
  const b = bollinger(new Array(25).fill(50));
  assert.deepEqual([b.upper[24], b.mid[24], b.lower[24]], [50, 50, 50]);
  assert.ok(Number.isNaN(b.mid[18]));
});

test('vwap weights by volume and starts again each exchange day', () => {
  const day1 = Date.UTC(2026, 11, 29, 4) / 1000;
  const day2 = day1 + 86400;
  assert.deepEqual(vwap([bar(day1, 10, 1), bar(day1 + 300, 20, 3), bar(day2, 40, 5)], 'IN'), [10, 17.5, 40]);
  assert.ok(Number.isNaN(vwap([bar(day1, 10, 0)], 'IN')[0]));
});

test('macd of a constant series is zero', () => {
  const m = macd(new Array(60).fill(7));
  assert.deepEqual([m.line[59], m.signal[59], m.histogram[59]], [0, 0, 0]);
});

test('a long plan reports reward against risk and a safe quantity', () => {
  const r = reviewPlan({ entry: 100, stop: 98, target: 106, capital: 100000, riskPct: 1 });
  assert.equal(r.side, 'long');
  assert.equal(r.reward, 3);
  assert.equal(r.qty, 500);
  assert.equal(r.loss, 1000);
  assert.equal(r.profit, 3000);
  assert.deepEqual(r.warnings, []);
});

test('bad plans are called out', () => {
  assert.match(reviewPlan({ entry: 100, stop: 98, target: 101, capital: 100000, riskPct: 1 }).warnings[0], /less than 3 times/);
  assert.match(reviewPlan({ entry: 100, stop: 98, target: 106, capital: 100000, riskPct: 5 }).warnings[0], /2%/);
  assert.equal(reviewPlan({ entry: 100, stop: 102, target: 106, capital: 100000, riskPct: 1 }).side, null);
  assert.equal(reviewPlan({ entry: 100, stop: 102, target: 94, capital: 100000, riskPct: 1 }).side, 'short');
});

test('alerts fire only when price reaches them', () => {
  assert.equal(alertHit({ price: 100, above: true }, 99), false);
  assert.equal(alertHit({ price: 100, above: true }, 100), true);
  assert.equal(alertHit({ price: 100, above: false }, 101), false);
  assert.equal(alertHit({ price: 100, above: false }, 98), true);
});

test('fibonacci levels run from the second point back to the first', () => {
  const levels = fibLevels(100, 200);
  assert.deepEqual([levels[0].price, levels.find((l) => l.ratio === 0.5)!.price, levels.at(-1)!.price], [200, 150, 100]);
});

test('every ready prompt carries the numbers and the safety rules', () => {
  for (const { id } of PROMPTS) {
    const text = buildPrompt(id, 'Price 123', 'Hinglish');
    assert.match(text, /Price 123/);
    assert.match(text, /Never promise profit/);
    assert.match(text, /Hinglish/);
  }
});

test('break-even win rate falls as the reward grows', () => {
  const at = (target: number) => reviewPlan({ entry: 100, stop: 90, target, capital: 100000, riskPct: 1 }).breakEven;
  assert.equal(at(110), 50);
  assert.equal(at(130), 25);
});

test('an AI plan is checked against the real price', () => {
  const ai = (entry: string, stop: string, target: string, verdict = 'long') => checkAiPlan({ verdict, entry, stop, targets: [target] }, 25300);
  assert.deepEqual(ai('25,300', '25,200', '25,600'), []);
  assert.match(ai('25300', '25400', '25500')[0], /wrong side/);
  assert.match(ai('2530', '2520', '2560')[0], /3% away/);
  assert.match(ai('', '', '')[0], /no complete/);
  assert.match(ai('25300', '25200', '25500')[0], /1:3/);
  assert.deepEqual(ai('', '', '', 'wait'), []);
});

test('what-if plans start at support and resistance and keep risk within the limit', () => {
  const a = { bias: { side: 'long' }, support: 90, resistance: 110, frames: [{ tf: 15, label: '15m', reading: { atr: 2, score: 0, rsi: 50, checks: [] } }] } as any;
  const [up, down] = scenarios(a, 100000, 1);
  assert.deepEqual([up.side, up.entry, up.stop, up.target1], ['long', 110, 107, 111.5]);
  assert.deepEqual([down.side, down.entry, down.stop, down.target1], ['short', 90, 93, 88.5]);
  assert.deepEqual([up.target2, down.target2, up.withTrend, down.withTrend], [119, 81, true, false]);
  assert.ok(up.loss <= 1000 && down.loss <= 1000);
  const [held] = scenarios(a, 100000, 1, 1, 'full');
  assert.deepEqual([held.target1, held.half, held.profit / held.loss], [119, undefined, 3]);
  assert.deepEqual(scenarios({ ...a, frames: [] }, 100000, 1), []);
});

test('a plan puts the stop on one side and both targets on the other, the final one at 1:3', () => {
  assert.deepEqual(makePlan('long', 100, 90), { side: 'long', entry: 100, stop: 90, target1: 105, target2: 130, half: true });
  assert.deepEqual(makePlan('short', 100, 110), { side: 'short', entry: 100, stop: 110, target1: 95, target2: 70, half: true });
  assert.deepEqual(makePlan('long', 100, 90, 'full'), { side: 'long', entry: 100, stop: 90, target1: 130, target2: 130 });
});

test('half a quantity respects the smallest tradable amount', () => {
  assert.deepEqual([halfOf(1), halfOf(3), halfOf(0.0003, 0.0001)], [0, 1, 0.0001]);
});
