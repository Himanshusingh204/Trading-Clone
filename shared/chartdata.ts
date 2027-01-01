import { tzOffset } from './markets.ts';
import { resample } from './resample.ts';
import { buildFrames } from './strategy.ts';
import type { Candle, MarketId } from './types.ts';

export const DAY = 1440;
export const WEEK = 10080;

function group(bars: Candle[], key: (time: number) => number): Candle[] {
  const out: Candle[] = [];
  let current = NaN;
  for (const b of bars) {
    const k = key(b.time);
    const last = out.at(-1);
    if (k !== current || !last) {
      current = k;
      out.push({ ...b });
      continue;
    }
    last.high = Math.max(last.high, b.high);
    last.low = Math.min(last.low, b.low);
    last.close = b.close;
    last.volume += b.volume;
  }
  return out;
}

/** Live prices arrive as 5m candles. This moves the newest 1h candle with them, which 4h, day and week are built from. */
export function followHour(data: { five: Candle[]; hour: Candle[] }, market: MarketId) {
  const newest = resample(data.five.slice(-12), 60, market).at(-1);
  const last = data.hour.at(-1);
  if (!newest || (last && newest.time < last.time)) return;
  if (!last || newest.time > last.time) data.hour.push(newest);
  else data.hour[data.hour.length - 1] = { ...last, high: Math.max(last.high, newest.high), low: Math.min(last.low, newest.low), close: newest.close };
}

/** Change from the previous day's close. `times` are when each daily candle started; a live one may repeat its day. */
export function dayChange(times: number[], closes: (number | null)[]): { last: number; pct: number } | null {
  const days = new Map<number, number>();
  // An hour of slack keeps a summer time change from splitting or joining days.
  times.forEach((t, i) => { if (closes[i]! > 0) days.set(Math.floor((t - times[0] + 3600) / 86400), closes[i]!); });
  const [previous, last] = [...days.values()].slice(-2);
  return last > 0 ? { last, pct: (last / previous - 1) * 100 } : null;
}

/** Candles for any chart interval. Day and week are for viewing only; the signal does not use them. */
export function barsFor(data: { five: Candle[]; hour: Candle[] }, market: MarketId, tf: number): Candle[] {
  const day = (t: number) => Math.floor((t + tzOffset(t, market)) / 86400);
  if (tf === DAY) return group(data.hour, day);
  // 1 Jan 1970 was a Thursday, so shifting by 3 starts each week on Monday.
  if (tf === WEEK) return group(data.hour, (t) => Math.floor((day(t) + 3) / 7));
  return buildFrames(data, market)[tf as 5];
}

export function heikinAshi(bars: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (const b of bars) {
    const prev = out.at(-1);
    const close = (b.open + b.high + b.low + b.close) / 4;
    const open = prev ? (prev.open + prev.close) / 2 : (b.open + b.close) / 2;
    out.push({ time: b.time, open, close, high: Math.max(b.high, open, close), low: Math.min(b.low, open, close), volume: b.volume });
  }
  return out;
}

export const snapPrice = (b: Candle, price: number) =>
  [b.open, b.high, b.low, b.close].reduce((best, v) => (Math.abs(v - price) < Math.abs(best - price) ? v : best));

/** Index of the first bar within `days` calendar days of the last one. */
export function rangeStart(bars: Candle[], days: number): number {
  const from = (bars.at(-1)?.time ?? 0) - days * 86400;
  return Math.max(0, bars.findIndex((b) => b.time >= from));
}

/**
 * Renko bricks: a new one only after price moves a full brick, so quiet time disappears.
 * Bricks formed by the same candle are joined, because a chart needs one bar per time.
 */
export function renko(bars: Candle[], size: number): Candle[] {
  if (!bars.length || !(size > 0)) return [];
  const out: Candle[] = [];
  let base = bars[0].close;
  for (const b of bars) {
    const moved = Math.trunc((b.close - base) / size);
    if (!moved) continue;
    const close = base + moved * size;
    out.push({ time: b.time, open: base, close, high: Math.max(base, close), low: Math.min(base, close), volume: b.volume });
    base = close;
  }
  return out;
}
