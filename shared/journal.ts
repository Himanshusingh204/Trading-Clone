import { simulate, type Order, type Trade } from './backtest.ts';
import { MARKETS, localClock } from './markets.ts';
import { closeTime, closedOnly } from './resample.ts';
import type { Position } from './risk.ts';
import type { Candle, MarketId, Side } from './types.ts';

/** A practice trade. Only what was decided is stored; the outcome is recomputed until it closes. */
export interface PaperTrade {
  id: string;
  symbol: string;
  market: MarketId;
  side: Side;
  openedAt: number;
  plannedEntry: number;
  stopDist: number;
  rr: number;
  qty: number;
  costPct: number;
  /** Percent of the capital at risk when it was opened. */
  riskPct?: number;
  /** The user's own review, once closed. */
  followed?: boolean;
  mistake?: Mistake;
  /** Older trades: move the stop to entry at 1R. */
  breakeven?: boolean;
  first?: Order['first'];
  source?: 'yahoo' | 'alpaca' | 'demo' | 'upstox' | 'fyers';
  /** Saved once closed, so it survives after the price history ages out. */
  result?: Result;
}

export interface Result {
  status: 'pending' | 'open' | 'closed';
  entry?: number;
  exit?: number;
  exitTime?: number;
  pct?: number;
  r?: number;
  reason?: Trade['reason'] | 'expired';
}

/** Shorter than the shortest history any source keeps, so one short reply cannot end a recent trade. */
const EXPIRY = 15 * 86400;

export type Settled = PaperTrade & Result;

/** Same fill rules as the backtest: next bar's open, stop first, square off at the session's end. */
export function settle(trade: PaperTrade, five: Candle[], now: number): Settled {
  if (trade.result) return { ...trade, ...trade.result };
  // If history no longer reaches back to the opening, a later bar must not pose as the fill.
  if (five.length && five[0].time > trade.openedAt) {
    // Once it is well out of reach the result can never be known; close it so the symbol is free again.
    return now - trade.openedAt > EXPIRY ? { ...trade, status: 'closed', reason: 'expired' } : { ...trade, status: 'pending' };
  }
  const after = closedOnly(five, 5, trade.market, now).filter((b) => b.time >= trade.openedAt);
  if (!after.length) return { ...trade, status: 'pending' };

  // simulate() fills on the bar after the signal, so give it a placeholder signal bar.
  const bars = [after[0], ...after];
  const day = bars.map((b) => localClock(b.time, trade.market).day);
  const sessionEnd = (i: number) => {
    if (i === 0) return false;
    const end = closeTime(bars[i], 5, trade.market);
    return localClock(end, trade.market).minute >= MARKETS[trade.market].close || (i + 1 < bars.length && day[i + 1] !== day[i]);
  };
  const orders = bars.map((_, i) => (i === 0 ? { side: trade.side, stopDist: trade.stopDist, rr: trade.rr, first: trade.first ?? (trade.breakeven ? { at: 1, size: 0 } : undefined) } : null));
  // A fill on the session's very last bar is refused by simulate(), so such a trade never starts.
  const [done] = simulate(bars, orders, trade.costPct, sessionEnd);
  if (!done) return { ...trade, status: 'closed', reason: 'day end', pct: 0, r: 0 };
  const stillOpen = done.reason === 'end of data';
  return {
    ...trade,
    status: stillOpen ? 'open' : 'closed',
    entry: done.entry, exit: done.exit, exitTime: done.exitTime,
    pct: done.pct, r: done.r, reason: stillOpen ? undefined : done.reason,
  };
}

export function journalStats(trades: Settled[]) {
  // Trades that never filled are not evidence either way.
  const closed = trades.filter((t) => t.status === 'closed' && t.entry !== undefined);
  return {
    closed: closed.length,
    winRate: closed.length ? (closed.filter((t) => t.pct! > 0).length / closed.length) * 100 : 0,
    totalR: closed.reduce((sum, t) => sum + t.r!, 0),
    /** 95% margin of the average. Uses the spread measured on past trades, as a handful of your own cannot show it. */
    margin: closed.length ? (closed.some((t) => !t.first?.size) ? 3.1 : 1.64) / Math.sqrt(closed.length) : 0,
  };
}

/** As the risk rules see it. Trades from before the rules did not store their risk; 1% was the default then. */
export const positionOf = (t: Settled): Position => ({
  symbol: t.symbol, market: t.market, side: t.side, riskPct: t.riskPct ?? 1, r: t.r,
  closedAt: t.status === 'closed' ? t.exitTime ?? t.openedAt : undefined,
});

/** What went wrong, for trades that did not follow the plan. */
export const MISTAKES = {
  early: 'Got in too early or too late', big: 'Traded too big', stop: 'Moved or ignored the stop', exit: 'Got out before the plan said so',
  revenge: 'Tried to win back a loss', bored: 'No real signal, just bored or excited', other: 'Something else',
} as const;
export type Mistake = keyof typeof MISTAKES;

/** How well the plan was followed, and what each mistake cost. */
export function habits(trades: Settled[]) {
  const done = trades.filter((t) => t.status === 'closed' && t.entry !== undefined);
  const reviewed = done.filter((t) => t.followed !== undefined);
  return {
    toReview: done.length - reviewed.length,
    reviewed: reviewed.length,
    followed: reviewed.filter((t) => t.followed).length,
    mistakes: (Object.keys(MISTAKES) as Mistake[]).map((id) => {
      const these = reviewed.filter((t) => !t.followed && t.mistake === id);
      return { id, count: these.length, r: these.reduce((sum, t) => sum + t.r!, 0) };
    }).filter((m) => m.count).sort((a, b) => a.r - b.r),
  };
}

/** For spreadsheets and other journalling tools. */
export function journalCsv(trades: Settled[]): string {
  const iso = (t?: number) => (t === undefined ? '' : new Date(t * 1000).toISOString());
  const rows = trades.map((t) => [
    iso(t.openedAt), t.symbol, t.side === 'long' ? 'buy' : 'sell', t.qty, t.status,
    t.entry, t.exit, iso(t.exitTime), t.pct, t.r, t.reason,
  ].map((v) => v ?? '').join(','));
  return ['opened,symbol,side,qty,status,entry,exit,closed,return_pct,result_r,reason', ...rows].join('\r\n') + '\r\n';
}
