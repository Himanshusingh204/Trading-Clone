// The one engine behind the strip, Signal, SMC, the stock list, Past test and the Planner.
// 4h and 1h give the direction, a 15m Smart Money rule gives the entry, and every trade has the same exits.
// The reversal rule is the exception: it looks for the turn itself, so it skips the direction checks.
import { report, simulate, type Order, type Report, type Trade, type Why } from './backtest.ts';
import { biasReader, type Bias } from './bias.ts';
import { TIMEFRAMES, localClock, money, tfLabel, type Timeframe } from './markets.ts';
import { closeTime, closedOnly } from './resample.ts';
import { reversal, type Forming, type ReversalOrder } from './reversal.ts';
import { SMC_IDS, smc, type RuleId, type SmcId, type SmcOrder, type Zone } from './smc.ts';
import { buildFrames, readFrames, type Plan, type Reading } from './strategy.ts';
import type { Feed, MarketId, Side } from './types.ts';

export const ENTRY_TF = 15;
/** The final target is 1:3 in both exit plans. */
export const FINAL_R = 3;

interface Exit {
  name: string;
  first?: { at: number; size: number };
  /** Result in R when every target is reached. */
  fullR: number;
  /** What to do after entering, in order. */
  steps: string[];
  /** From the back-test of 1 Jan 2027, in docs/STRATEGY.md. */
  measured: string;
}

/** The two ways to leave a trade. The entry and the stop are the same in both. */
export const EXITS = {
  half: {
    name: 'Close half early',
    first: { at: 0.5, size: 0.5 },
    fullR: 1.75,
    steps: [
      'Target 1 hit (half the risk away): close half and move the stop to your entry price.',
      'Final target hit (1:3): close the rest.',
      'If both targets are hit the whole trade makes 1.75 times the risk, because half was closed early.',
    ],
    measured: 'In testing 61-64% won, but it still lost a little after fees',
  },
  full: {
    name: 'Hold for 1:3',
    first: undefined,
    fullR: FINAL_R,
    steps: [
      'Keep the whole position and leave the stop where it is.',
      'Target hit (1:3): close everything.',
    ],
    measured: 'In testing 35-46% won, and came out close to zero after fees',
  },
} satisfies Record<string, Exit>;
export type ExitId = keyof typeof EXITS;
export const EXIT_IDS = Object.keys(EXITS) as ExitId[];
const exitOf = (id: ExitId): Exit => EXITS[id];

/** What testing showed for the rule in use. The reversal rule was measured on its own. */
export const measuredFor = (rule: Rule, exit: ExitId): string => (rule !== 'reversal' ? EXITS[exit].measured
  : exit === 'half' ? 'In testing this reversal rule won 52-65%, and lost money after fees on stocks it had not seen'
  : 'In testing this reversal rule won 44-51%, and lost money after fees on stocks it had not seen');

/** Costs may use up at most this share of the risk. Tighter stops lose to fees. */
export const MAX_COST_SHARE = 0.15;

/** 'all' means the three Smart Money rules together. */
export type Rule = 'all' | RuleId;

/** With one target, both target fields hold it. */
export function makePlan(side: Side, entry: number, stop: number, exit: ExitId = 'half'): Plan {
  const { first } = exitOf(exit);
  const risk = entry - stop; // negative for a sell, which puts both targets below
  const final = entry + FINAL_R * risk;
  return first ? { side, entry, stop, target1: entry + first.at * risk, target2: final, half: true } : { side, entry, stop, target1: final, target2: final };
}

export interface Settings {
  rule?: Rule;
  exit?: ExitId;
  /** Round-trip cost in percent. */
  costPct?: number;
  /** False skips the trend, sideways and cost checks. */
  filtered?: boolean;
}

interface Entry extends Order { rule: RuleId; stop: number }

interface Read {
  id: RuleId;
  orders: (SmcOrder & Partial<ReversalOrder> | null)[];
  zones: Zone[];
  swings: { high?: number; low?: number };
  forming?: Forming | null;
}

/** Entries the checks refused, by reason. */
export type Skipped = Record<'sideways' | 'mixed' | 'against' | 'fees' | 'history', number>;

/** Every 15m candle that gave an entry. */
function findEntries(feed: Feed, market: MarketId, bars: ReturnType<typeof buildFrames>[15], { rule = 'all', exit = 'half', costPct = 0, filtered = true }: Settings) {
  const biasAt = biasReader(feed, market);
  const turning = rule === 'reversal';
  const reads: Read[] = turning ? [{ id: rule, zones: [], swings: {}, ...reversal(bars) }]
    : (rule === 'all' ? SMC_IDS : [rule as SmcId]).map((id) => ({ id, ...smc(bars, id) }));
  const tooTight = (i: number, stopDist: number) => (costPct / 100) * bars[i].close > MAX_COST_SHARE * stopDist;
  const skipped: Skipped = { sideways: 0, mixed: 0, against: 0, fees: 0, history: 0 };
  const entries = bars.map((bar, i): Entry | null => {
    const hits = reads.filter((r) => r.orders[i]);
    if (!hits.length) return null;
    const bias = filtered ? biasAt(closeTime(bar, ENTRY_TF, market)) : null;
    const side = bias && !turning ? bias.side : hits[0].orders[i]!.side;
    const agreed = hits.filter((r) => r.orders[i]!.side === side);
    const hit = agreed.find((r) => !(filtered && tooTight(i, r.orders[i]!.stopDist)));
    if (!hit) {
      const state = turning ? 'trend' : bias!.state;
      skipped[state === 'no history' ? 'history' : state !== 'trend' ? state : agreed.length ? 'fees' : 'against']++;
      return null;
    }
    const { side: way, stopDist, stop, level, rsi, broke } = hit.orders[i]!;
    const why: Why = {
      signal: bar.time, level, rsi, broke, costShare: ((costPct / 100) * bar.close) / stopDist,
      trend: bias?.h4 && bias.h1 ? { h4: bias.h4.score, h1: bias.h1.score, movement: bias.movement } : undefined,
    };
    return { side: way, stopDist, stop, rr: FINAL_R, first: exitOf(exit).first, rule: hit.id, why };
  });
  return { entries, reads, biasAt, tooTight, skipped, turning };
}

/** Fills at the next open, stop first, squared off at the day's end. */
function tradesFrom(bars: ReturnType<typeof buildFrames>[15], entries: (Entry | null)[], market: MarketId, costPct: number): Trade[] {
  const day = bars.map((b) => localClock(b.time, market).day);
  // The final bar of the data is only a day end if the session really finished there.
  return simulate(bars, entries, costPct, (i) => i + 1 < bars.length && day[i + 1] !== day[i]);
}

export interface FrameView {
  tf: Timeframe;
  label: string;
  reading: Reading | null;
}

export interface Waiting { rule: RuleId; text: string; plan: Plan | null }

export interface Analysis {
  /** Set only when an entry is on right now. */
  side: Side | null;
  reason: string;
  bias: Bias;
  frames: FrameView[];
  price: number;
  plan: Plan | null;
  /** Which rule gave the entry. */
  rule: RuleId | null;
  /** Set only when the reversal rule is in use: the turn that may be starting, if any. */
  reversal?: { forming: Forming | null };
  /** What has to happen for an entry, in the direction of the trend. Empty when the trend check fails. */
  waiting: Waiting[];
  /** What the back-test did on these candles, newest last. The chart draws these. */
  trades: Trade[];
  /** Every past signal, newest last, including those skipped because a trade was already open. */
  past: { time: number; side: Side; plan: Plan }[];
  support: number;
  resistance: number;
}

/** The close that would confirm a reversal, with the levels a trade would then have. */
function waitingForTurn({ side, needs, stop, stretched }: Forming, exit?: ExitId): Waiting[] {
  if (!stretched || needs === undefined) return [];
  const long = side === 'long';
  return [{
    rule: 'reversal',
    plan: { ...makePlan(side, needs, stop, exit), pending: true },
    text: `A turn ${long ? 'up' : 'down'} may be forming. ${long ? 'Buy' : 'Sell'} only if a 15m candle closes ${long ? 'above' : 'below'} ${money(needs)}.`,
  }];
}

function waitingFor({ id, zones, swings }: Read, side: Side, exit?: ExitId): Waiting[] {
  const long = side === 'long';
  if (id === 'sweep') {
    const level = long ? swings.low : swings.high;
    if (level === undefined) return [];
    return [{ rule: id, plan: null, text: long ? `Buy if a 15m candle dips below ${money(level)} and closes back above it.` : `Sell if a 15m candle pokes above ${money(level)} and closes back below it.` }];
  }
  return zones.filter((z) => z.side === side).map((z) => ({
    rule: id,
    plan: { ...makePlan(side, long ? z.high : z.low, z.stop, exit), pending: true },
    text: `${long ? 'Buy' : 'Sell'} only if price returns to ${money(z.low)} – ${money(z.high)} and a 15m candle closes ${long ? 'up' : 'down'}.`,
  }));
}

/** What to do with this symbol at `now`, using only closed candles. */
export function analyze(feed: Feed, market: MarketId, now: number, settings: Settings = {}): Analysis {
  const { exit } = settings;
  const all = buildFrames(feed, market);
  const frames = TIMEFRAMES.map((tf) => ({ tf, label: tfLabel(tf), reading: readFrames(closedOnly(all[tf], tf, market, now)).at(-1) ?? null }));
  const bars = closedOnly(all[ENTRY_TF], ENTRY_TF, market, now);
  const { entries, reads, biasAt, tooTight, turning } = findEntries(feed, market, bars, settings);
  const bias = biasAt(now);
  const last = bars.length - 1;
  const price = closedOnly(all[5], 5, market, now).at(-1)?.close ?? NaN;
  // Nearest swing levels: the range of the last 40 closed 15-minute bars.
  const window = bars.slice(-40);
  const base = {
    bias, frames, price,
    support: Math.min(...window.map((b) => b.low)),
    resistance: Math.max(...window.map((b) => b.high)),
    trades: tradesFrom(bars, entries, market, settings.costPct ?? 0),
    past: entries.flatMap((e, i) => (e ? [{ time: bars[i].time, side: e.side, plan: makePlan(e.side, bars[i].close, e.stop, exit) }] : [])),
    waiting: turning ? (reads[0].forming ? waitingForTurn(reads[0].forming, exit) : [])
      : bias.side ? reads.flatMap((r) => waitingFor(r, bias.side!, exit)) : [],
    reversal: turning ? { forming: reads[0].forming ?? null } : undefined,
  };
  const allowed = (side?: Side) => !!side && (turning || side === bias.side);

  const entry = entries[last];
  // `now` can be past the next 1h close, so the view must still agree.
  if (entry && allowed(entry.side)) {
    const reason = turning ? `A stretched ${entry.side === 'long' ? 'fall' : 'rise'} has broken the other way on 15m. This can go against the bigger trend.` : bias.reason;
    return { ...base, side: entry.side, rule: entry.rule, plan: makePlan(entry.side, bars[last].close, entry.stop, exit), reason };
  }
  const tight = reads.some((r) => allowed(r.orders[last]?.side) && tooTight(last, r.orders[last]!.stopDist));
  const reason = !turning && !bias.side ? bias.reason
    : tight ? 'An entry came, but its stop is so close that fees would eat the trade. Skip it.'
    : turning ? (base.waiting[0]?.text ?? 'No reversal is forming on 15m. Most of the time there is none.')
    : `${bias.reason} Waiting for a 15m entry.`;
  return { ...base, side: null, rule: null, plan: null, reason };
}

/** How far price may run from the signal, in R, before the entry is gone. */
export const LATE_R = 0.25;

/** Turns a signal into "wait" when price has already left the entry. Late entries did worse in every test. */
export function unlessLate(a: Analysis, last: number): Analysis {
  if (!a.side || !a.plan) return a;
  const moved = Math.abs(last - a.plan.entry) / Math.abs(a.plan.entry - a.plan.stop);
  if (!(moved > LATE_R)) return a;
  return { ...a, side: null, rule: null, plan: null, reason: `A ${a.side === 'long' ? 'Buy' : 'Sell'} signal came, but price has already moved ${moved.toFixed(1)}R away from it. Let this one go.` };
}

export interface SignalReport extends Report {
  skipped: Skipped;
  /** Entries that passed the checks but came while a trade was open or as the day was ending. */
  busy: number;
}

/** Intraday back-test of the same entries. */
export function backtest(feed: Feed, market: MarketId, costPct: number, settings: Omit<Settings, 'costPct'> = {}): SignalReport {
  const bars = buildFrames(feed, market)[ENTRY_TF];
  const { entries, skipped } = findEntries(feed, market, bars, { ...settings, costPct });
  const trades = tradesFrom(bars, entries, market, costPct);
  return { ...report(bars, trades), skipped, busy: entries.filter(Boolean).length - trades.length };
}
