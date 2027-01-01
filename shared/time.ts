// Every time the app shows, and whether a market is open.
import { NSE_HOLIDAYS, NYSE_HOLIDAYS } from './holidays.ts';
import { MARKETS, localClock, tzOffset } from './markets.ts';
import type { MarketId } from './types.ts';

const formats = new Map<string, Intl.DateTimeFormat>();

/** `zone` undefined means this device's own time zone. Each old time gets the summer time rule of its own date. */
function parts(time: number, zone: string | undefined): Record<string, string> {
  let format = formats.get(zone ?? '');
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, hourCycle: 'h23', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formats.set(zone ?? '', format);
  }
  return Object.fromEntries(format.formatToParts(time * 1000).map((p) => [p.type, p.value]));
}

const dayName = (p: Record<string, string>) => `${p.day} ${p.month} ${p.year}`;

/**
 * "Today 15:41", "Yesterday 09:15", "Mon 28 Dec, 13:00", and with the year once it is not this year's,
 * so an old trade can never be mistaken for a new one.
 */
export function formatWhen(time: number, zone: string | undefined, now: number): string {
  const then = parts(time, zone);
  const today = parts(now, zone);
  const clock = `${then.hour}:${then.minute}`;
  if (dayName(then) === dayName(today)) return `Today ${clock}`;
  if (dayName(then) === dayName(parts(now - 86400, zone))) return `Yesterday ${clock}`;
  const year = then.year === today.year ? '' : ` ${then.year}`;
  return `${then.weekday} ${then.day} ${then.month}${year}, ${clock}`;
}

/** The full date and time with seconds, for the clock that is always on screen. */
export function formatNow(now: number, zone: string | undefined): string {
  const p = parts(now, zone);
  return `${p.weekday} ${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute}:${p.second}`;
}

/** "2d 3h", "2h 05m" or "4m 09s". */
export function formatSpan(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const two = (n: number) => String(n).padStart(2, '0');
  if (s >= 86400) return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${two(Math.floor((s % 3600) / 60))}m`;
  return `${Math.floor(s / 60)}m ${two(s % 60)}s`;
}

/** `day` counts days since 1 Jan 1970 on the exchange's own calendar. */
export function isTradingDay(day: number, market: MarketId): boolean {
  if (market === 'GL') return true;
  const weekday = (day + 4) % 7; // day 0 was a Thursday
  if (weekday === 0 || weekday === 6) return false;
  const holidays = market === 'IN' ? NSE_HOLIDAYS : NYSE_HOLIDAYS;
  return !holidays.has(new Date(day * 86400_000).toISOString().slice(0, 10));
}

export interface Session {
  open: boolean;
  /** When it next closes (if open) or opens (if closed). Null for a market that never shuts. */
  changesAt: number | null;
}

export function session(market: MarketId, now: number): Session {
  if (market === 'GL') return { open: true, changesAt: null };
  const { open, close } = MARKETS[market];
  const today = localClock(now, market).day;
  for (let day = today; day < today + 15; day++) {
    if (!isTradingDay(day, market)) continue;
    // Noon is never near a clock change, so it gives the right offset for the whole day.
    const midnight = day * 86400 - tzOffset(day * 86400 + 43200, market);
    const starts = midnight + open * 60;
    const ends = midnight + close * 60;
    if (now < starts) return { open: false, changesAt: starts };
    if (now < ends) return { open: true, changesAt: ends };
  }
  return { open: false, changesAt: null };
}
