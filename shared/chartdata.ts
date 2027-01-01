import { tzOffset } from './markets.ts';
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
