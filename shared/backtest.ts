import type { Level, RuleId } from './smc.ts';
import type { Candle, Side } from './types.ts';

/** What the rule saw when it asked for the trade. explain.ts puts it into words. */
export interface Why {
  /** Open time of the 15m candle that gave the entry. */
  signal: number;
  level: Level;
  /** Share of the risk that fees use up. */
  costShare: number;
  /** The higher-timeframe scores, and the one-way movement on 1h. */
  trend?: { h4: number; h1: number; movement: number };
  /** Only for the reversal rule. */
  rsi?: number;
  broke?: number;
}

export interface Order {
  side: Side;
  stopDist: number;
  /** Target distance as a multiple of stopDist. */
  rr: number;
  /** At `at` R this share of the position is sold and the stop moves to the entry price. Size 0 only moves the stop. */
  first?: { at: number; size: number };
  /** Which entry rule asked for it. */
  rule?: RuleId;
  why?: Why;
}

export interface Trade {
  side: Side;
  entryTime: number;
  exitTime: number;
  entry: number;
  /** Where the last part was closed. */
  exit: number;
  /** The stop and final target set at the entry. */
  stop: number;
  target: number;
  /** When and where the first part was closed early. */
  first?: { time: number; price: number };
  rule?: RuleId;
  why?: Why;
  /** Net return on the position, percent, after costs. */
  pct: number;
  /** Net result in units of the initial risk. */
  r: number;
  reason: 'stop' | 'breakeven' | 'half, then entry' | 'target' | 'day end' | 'end of data';
}

/**
 * Bar-by-bar fill model, deliberately pessimistic:
 * - a signal on bar i fills at the open of bar i+1;
 * - if one bar touches both stop and target, the stop counts;
 * - a gap past the stop fills at the open.
 * `isDayEnd` forces an intraday square-off at that bar's close.
 */
export function simulate(
  bars: Candle[],
  orders: (Order | null)[],
  costPct: number,
  isDayEnd: (i: number) => boolean = () => false,
): Trade[] {
  const trades: Trade[] = [];
  let open: { order: Order; entry: number; time: number; stop: number; target: number; sold: number; gained: number; first?: Trade['first'] } | null = null;

  for (let i = 1; i < bars.length; i++) {
    const bar = bars[i];
    const order = orders[i - 1];
    // No new position across the overnight gap.
    if (!open && order && !isDayEnd(i - 1) && !isDayEnd(i)) {
      const dir = order.side === 'long' ? 1 : -1;
      const entry = bar.open;
      open = {
        order, entry, time: bar.time,
        stop: entry - dir * order.stopDist,
        target: entry + dir * order.stopDist * order.rr,
        sold: 0,
        gained: 0,
      };
    }
    if (!open) continue;

    const long = open.order.side === 'long';
    const dir = long ? 1 : -1;
    const { first, stopDist } = open.order;
    const reached = !!first && open.stop !== open.entry && (long ? bar.high >= open.entry + first.at * stopDist : bar.low <= open.entry - first.at * stopDist);
    const stopped = long ? bar.low <= open.stop : bar.high >= open.stop;
    let exit: number | null = null;
    let reason: Trade['reason'] = 'stop';
    if (stopped) {
      exit = long ? Math.min(bar.open, open.stop) : Math.max(bar.open, open.stop);
      if (open.stop === open.entry) reason = open.sold ? 'half, then entry' : 'breakeven';
    } else if (long ? bar.high >= open.target : bar.low <= open.target) {
      exit = open.target;
      reason = 'target';
    } else if (isDayEnd(i)) {
      exit = bar.close;
      reason = 'day end';
    } else if (i === bars.length - 1) {
      exit = bar.close;
      reason = 'end of data';
    }
    // The first target lies before every exit except the stop, which is assumed to come first.
    if (reached && !stopped) {
      open.sold = first!.size;
      open.gained = first!.size * first!.at * stopDist;
      if (first!.size) open.first = { time: bar.time, price: open.entry + dir * first!.at * stopDist };
    }
    if (exit === null) {
      // Applies from the next candle: inside one candle we cannot know which price came first.
      if (reached) open.stop = open.entry;
      continue;
    }

    // costPct is the round-trip cost (brokerage, taxes, slippage) as % of position value.
    const pct = ((open.gained + (1 - open.sold) * dir * (exit - open.entry)) * 100) / open.entry - costPct;
    const r = pct / ((stopDist * 100) / open.entry);
    trades.push({
      side: open.order.side, entryTime: open.time, exitTime: bar.time, entry: open.entry, exit,
      stop: open.entry - dir * stopDist, target: open.target, first: open.first, rule: open.order.rule, why: open.order.why, pct, r, reason,
    });
    open = null;
  }
  return trades;
}

/** How each ending is worded on screen. */
export const ENDINGS: Record<Trade['reason'], string> = {
  target: 'Final target hit',
  'half, then entry': 'Half closed at target 1, rest at the entry price',
  breakeven: 'Stop moved to entry, then hit',
  stop: 'Stop loss hit',
  'day end': 'Closed at the end of the day',
  'end of data': 'Still open',
};

/** The most losing trades in a row. */
export function longestLosingRun(trades: Trade[]): number {
  let run = 0;
  let worst = 0;
  for (const t of trades) {
    run = t.pct > 0 ? 0 : run + 1;
    worst = Math.max(worst, run);
  }
  return worst;
}

/** For spreadsheets: one line per trade, times in UTC. `reasons` puts the explanation in the last column. */
export function tradesCsv(symbol: string, trades: Trade[], reasons: (t: Trade) => string = () => ''): string {
  const iso = (t?: number) => (t === undefined ? '' : new Date(t * 1000).toISOString());
  const rows = trades.map((t) => [
    symbol, t.rule ?? '', t.side === 'long' ? 'buy' : 'sell', iso(t.entryTime), t.entry, t.stop, t.target,
    iso(t.first?.time), t.first?.price ?? '', iso(t.exitTime), t.exit, `"${ENDINGS[t.reason]}"`, t.pct, t.r, `"${reasons(t).replaceAll('"', '""')}"`,
  ].join(','));
  return ['symbol,rule,side,entry_time,entry,stop,target,half_closed_time,half_closed_price,exit_time,exit,ending,return_pct,result_r,why', ...rows].join('\r\n') + '\r\n';
}

export interface Report {
  trades: Trade[];
  winRate: number;
  totalPct: number;
  avgR: number;
  profitFactor: number;
  maxDrawdownPct: number;
  buyHoldPct: number;
  equity: { time: number; value: number }[];
  from: number;
  to: number;
}

/** Totals for a list of trades taken on these candles. */
export function report(base: Candle[], trades: Trade[]): Report {
  let equity = 100;
  let peak = 100;
  let maxDrawdownPct = 0;
  let gain = 0;
  let loss = 0;
  const curve = base.length ? [{ time: base[0].time, value: 100 }] : [];
  for (const t of trades) {
    equity *= 1 + t.pct / 100;
    peak = Math.max(peak, equity);
    maxDrawdownPct = Math.max(maxDrawdownPct, ((peak - equity) / peak) * 100);
    if (t.pct > 0) gain += t.pct;
    else loss -= t.pct;
    curve.push({ time: t.exitTime, value: equity });
  }
  return {
    trades,
    winRate: trades.length ? (trades.filter((t) => t.pct > 0).length / trades.length) * 100 : 0,
    totalPct: equity - 100,
    avgR: trades.length ? trades.reduce((s, t) => s + t.r, 0) / trades.length : 0,
    profitFactor: loss ? gain / loss : gain ? Infinity : 0,
    maxDrawdownPct,
    buyHoldPct: base.length ? (base[base.length - 1].close / base[0].open - 1) * 100 : 0,
    equity: curve,
    from: base[0]?.time ?? 0,
    to: base[base.length - 1]?.time ?? 0,
  };
}

/** One honest figure for many symbols: every trade counts once. */
export function summarize(reports: Report[]) {
  const trades = reports.flatMap((r) => r.trades);
  return {
    symbols: reports.length,
    trades: trades.length,
    winRate: trades.length ? (trades.filter((t) => t.pct > 0).length / trades.length) * 100 : 0,
    avgR: trades.length ? trades.reduce((sum, t) => sum + t.r, 0) / trades.length : 0,
    profitable: reports.filter((r) => r.totalPct > 0).length,
    beatHolding: reports.filter((r) => r.totalPct > r.buyHoldPct).length,
  };
}
