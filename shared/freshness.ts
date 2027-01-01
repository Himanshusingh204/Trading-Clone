import { NSE_HOLIDAYS, NYSE_HOLIDAYS } from './holidays.ts';
import { MARKETS, localClock } from './markets.ts';
import type { Candle, MarketId } from './types.ts';

export type Freshness = 'live' | 'stale' | 'closed';
/** A 5m candle's own length plus one 15m candle. Older than that, the price may be somewhere else. */
const MAX_AGE = 20 * 60;

/** Whether a signal built from these 5m bars may be acted on. Holidays show up as 'stale'. */
export function freshness(five: Candle[], market: MarketId, now: number): Freshness {
  const { day, minute } = localClock(now, market);
  const weekday = (day + 4) % 7; // day 0 was a Thursday
  const { open, close } = MARKETS[market];
  if (((weekday === 0 || weekday === 6) && market !== 'GL') || minute < open || minute >= close) return 'closed';
  const holidays = market === 'IN' ? NSE_HOLIDAYS : market === 'US' ? NYSE_HOLIDAYS : null;
  if (holidays?.has(new Date(day * 86400_000).toISOString().slice(0, 10))) return 'closed';
  const last = five.at(-1);
  return last && now - last.time <= MAX_AGE ? 'live' : 'stale';
}

/** A delayed feed must not let a half-formed candle count as closed. */
export const asOfTime = (now: number, quoteTime: number | undefined): number =>
  quoteTime ? Math.min(now, quoteTime) : now;
