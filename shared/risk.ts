// The risk rules of docs/TRADING_MASTER_PLAN.md, section 4. Practice trades and the long test both obey them.
import { localClock } from './markets.ts';
import type { MarketId, Side } from './types.ts';
import { LISTS } from './universe.ts';

export const LIMITS = { trades: 3, openRisk: 1.5, day: -2, week: -5 } as const;

export interface Position {
  symbol: string;
  market: MarketId;
  side: Side;
  /** Percent of the capital lost if the stop is hit. */
  riskPct: number;
  /** Missing while it is still running. */
  closedAt?: number;
  /** Result so far, or the final one. */
  r?: number;
}

const GROUPS = ['IT', 'Auto', 'Pharma', 'FMCG', 'Energy', 'Metals', 'Banks', 'Finance', 'Defence and rail', 'Property', 'Indices', 'Technology', 'Banks and finance', 'Health', 'Shops and food', 'Fast movers', 'ETFs', 'Crypto', 'Gold, metals, energy'];

/** Things that tend to move together. A name on no list counts only as itself. */
export function groupOf(symbol: string): string {
  for (const lists of Object.values(LISTS)) {
    for (const [name, symbols] of Object.entries(lists)) if (GROUPS.includes(name) && (symbols as readonly string[]).includes(symbol)) return name;
  }
  return symbol.endsWith('-USD') ? 'Crypto' : symbol;
}

/** Day 0 was a Thursday, so this counts weeks from Monday. */
const weekOf = (day: number) => Math.floor((day + 3) / 7);

/** Where the account stands. Losses on trades still running count; their gains do not, as they can vanish. */
export function standing(all: Position[], market: MarketId, now: number) {
  const today = localClock(now, market).day;
  const open = all.filter((p) => p.closedAt === undefined);
  const losing = open.reduce((sum, p) => sum + Math.min(0, p.r ?? 0), 0);
  const closedIn = (same: (day: number) => boolean) => all.reduce((sum, p) => sum + (p.closedAt !== undefined && same(localClock(p.closedAt, market).day) ? p.r ?? 0 : 0), 0);
  return {
    open,
    openRisk: open.reduce((sum, p) => sum + p.riskPct, 0),
    day: closedIn((d) => d === today) + losing,
    week: closedIn((d) => weekOf(d) === weekOf(today)) + losing,
  };
}

/** Why a new trade is not allowed now, in words for the user, or null when it is fine. */
export function refusal(all: Position[], next: Position, now: number): string | null {
  const s = standing(all, next.market, now);
  if (s.week <= LIMITS.week) return `You are down ${Math.abs(s.week).toFixed(1)}R this week. The limit is ${-LIMITS.week}R, so rest until Monday.`;
  if (s.day <= LIMITS.day) return `You are down ${Math.abs(s.day).toFixed(1)}R today, counting trades still open. The limit is ${-LIMITS.day}R, so stop for today.`;
  if (s.open.some((p) => p.symbol === next.symbol)) return 'This symbol already has a practice trade running.';
  if (s.open.length >= LIMITS.trades) return `You already have ${LIMITS.trades} trades open, which is the limit. Let one finish first.`;
  const group = groupOf(next.symbol);
  const twin = s.open.find((p) => p.side === next.side && groupOf(p.symbol) === group);
  if (twin) return `You already have a ${next.side === 'long' ? 'Buy' : 'Sell'} open in the same group (${group}). They often win or lose together, so take only one.`;
  // A little slack, because whole shares never match the percentage exactly.
  if (s.openRisk + next.riskPct > LIMITS.openRisk + 0.01) return `This would put ${(s.openRisk + next.riskPct).toFixed(1)}% of your capital at risk at once. The limit is ${LIMITS.openRisk}%. Use a smaller quantity.`;
  return null;
}
