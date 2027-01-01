// The long test of docs/TRADING_MASTER_PLAN.md: one frozen rule, a fixed list, and only candles from after the start.
import { localClock } from './markets.ts';
import { LIMITS, refusal, type Position } from './risk.ts';
import type { Side } from './types.ts';
import { LISTS } from './universe.ts';

/** Nothing here may change while a test runs. A change needs a new `version`, which starts a new test. */
export const FROZEN = { version: 1, rule: 'all', costPct: 0.15, riskPct: 0.5, symbols: LISTS.IN['NIFTY 50'] } as const;
export const DAYS_NEEDED = 125;
/** The fall at which to stop and think, and the one that ends the test. */
export const PAUSE_R = 15;
export const END_R = 30;

/** One finished trade, as small as it can be stored. */
export interface Recorded { symbol: string; side: Side; entryTime: number; exitTime: number; entry: number; stop: number; r: number }

export interface Ledger {
  version: number;
  start: number;
  /** When the prices were last looked at. */
  updated: number;
  /** Exchange day numbers the test has seen. */
  days: number[];
  /** Symbols whose prices could not be read last time. */
  failed: string[];
  half: Recorded[];
  full: Recorded[];
}

const mean = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const dayOf = (t: Recorded) => localClock(t.entryTime, 'IN').day;

function byDay(trades: Recorded[]): number[][] {
  const days = new Map<number, number[]>();
  for (const t of trades) days.set(dayOf(t), [...(days.get(dayOf(t)) ?? []), t.r]);
  return [...days.values()];
}

/** 95% margin of the average, allowing for trades of one day winning and losing together. */
export function margin(trades: Recorded[]): number {
  const m = mean(trades.map((t) => t.r));
  const days = byDay(trades);
  if (days.length < 2) return Infinity;
  const spread = days.reduce((sum, list) => sum + list.reduce((a, r) => a + r - m, 0) ** 2, 0);
  return (1.96 * Math.sqrt(spread * (days.length / (days.length - 1)))) / trades.length;
}

/** The trades a person keeping to the risk rules could have taken. */
export function allowed(trades: Recorded[]): Recorded[] {
  const taken: Recorded[] = [];
  const as = (t: Recorded, now: number): Position => ({ symbol: t.symbol, market: 'IN', side: t.side, riskPct: FROZEN.riskPct, ...(t.exitTime <= now ? { closedAt: t.exitTime, r: t.r } : {}) });
  for (const t of [...trades].sort((a, b) => a.entryTime - b.entryTime || a.symbol.localeCompare(b.symbol))) {
    const now = t.entryTime;
    // Older trades can no longer touch today's or this week's limits.
    const recent = taken.slice(-60).map((x) => as(x, now));
    if (!refusal(recent, { symbol: t.symbol, market: 'IN', side: t.side, riskPct: FROZEN.riskPct }, now)) taken.push(t);
  }
  return taken;
}

/** The deepest fall from a peak, in R, in the order trades closed. */
export function deepestFall(trades: Recorded[]): number {
  let total = 0, peak = 0, worst = 0;
  for (const t of [...trades].sort((a, b) => a.exitTime - b.exitTime)) {
    total += t.r;
    peak = Math.max(peak, total);
    worst = Math.max(worst, peak - total);
  }
  return worst;
}

export interface Gate { name: string; detail: string; pass: boolean }

/** The result so far and the gates it has to pass. Gates mean little before `ready`. */
export function judge(ledger: Ledger, exit: 'half' | 'full') {
  const trades = [...ledger[exit]].sort((a, b) => a.entryTime - b.entryTime);
  const average = mean(trades.map((t) => t.r));
  const error = margin(trades);
  const dearer = mean(trades.map((t) => t.r - (0.5 * FROZEN.costPct) / ((Math.abs(t.entry - t.stop) * 100) / t.entry)));
  const middle = [...ledger.days].sort((a, b) => a - b)[Math.floor(ledger.days.length / 2)] ?? 0;
  const early = mean(trades.filter((t) => dayOf(t) < middle).map((t) => t.r));
  const late = mean(trades.filter((t) => dayOf(t) >= middle).map((t) => t.r));
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  const ordinary = mean(byDay(trades).sort((a, b) => sum(b) - sum(a)).slice(5).flat());
  const fall = deepestFall(allowed(trades));
  const r = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}R`;
  const any = trades.length > 0;
  const gates: Gate[] = [
    { name: 'Makes money after costs', detail: any ? `${r(average)} a trade, give or take ${Number.isFinite(error) ? `${error.toFixed(2)}R` : 'an unknown amount'}` : 'no trades yet', pass: any && average - error > 0 },
    { name: 'Still does with costs 50% higher', detail: any ? r(dearer) : 'no trades yet', pass: any && dearer > 0 },
    { name: 'Not one lucky patch', detail: any ? `first half ${r(early)}, second half ${r(late)}, without the 5 best days ${r(ordinary)}` : 'no trades yet', pass: any && early > 0 && late > 0 && ordinary > 0 },
    { name: `Never falls ${END_R}R from its best`, detail: `deepest fall ${fall.toFixed(1)}R, keeping to the risk rules (at most ${LIMITS.trades} trades open)`, pass: any && fall < END_R },
  ];
  return { trades: trades.length, winRate: any ? (trades.filter((t) => t.r > 0).length / trades.length) * 100 : 0, average, error, fall, gates, ready: ledger.days.length >= DAYS_NEEDED };
}
