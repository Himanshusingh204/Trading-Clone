// The figures every trading screen shows beside the price.
import { tzOffset } from './markets.ts';
import type { Candle, SymbolData } from './types.ts';

export interface KeyStats {
  open: number;
  high: number;
  low: number;
  /** The last candle of the day before; NaN when there is none. */
  prevClose: number;
  /** Zero when the source reports none, as for an index. */
  volume: number;
  yearHigh: number;
  yearLow: number;
}

const highest = (bars: Candle[]) => bars.reduce((best, b) => Math.max(best, b.high), -Infinity);
const lowest = (bars: Candle[]) => bars.reduce((best, b) => Math.min(best, b.low), Infinity);

/** "Today" is the exchange day of the newest candle, so a closed market still shows its last session. */
export function keyStats({ five, hour, market }: Pick<SymbolData, 'five' | 'hour' | 'market'>): KeyStats | null {
  const last = five.at(-1);
  if (!last) return null;
  const day = (t: number) => Math.floor((t + tzOffset(t, market)) / 86400);
  const today = day(last.time);
  const bars = five.filter((b) => day(b.time) === today);
  const year = [...hour.filter((b) => b.time > last.time - 365 * 86400), ...bars];
  return {
    open: bars[0].open,
    high: highest(bars),
    low: lowest(bars),
    prevClose: hour.findLast((b) => day(b.time) < today)?.close ?? NaN,
    volume: bars.reduce((sum, b) => sum + b.volume, 0),
    yearHigh: highest(year),
    yearLow: lowest(year),
  };
}

/** Last price and change: the provider's own figures, or from the candles when it gives none. */
export function dayMove(d: SymbolData) {
  if (d.quote) return { ...d.quote, diff: d.quote.last - d.quote.last / (1 + d.quote.pct / 100) };
  const last = d.five.at(-1)?.close ?? NaN;
  const day = (t: number) => Math.floor((t + tzOffset(t, d.market)) / 86400);
  const today = day(d.five.at(-1)?.time ?? 0);
  const prev = d.hour.findLast((b) => day(b.time) < today)?.close ?? last;
  return { last, diff: last - prev, pct: (last / prev - 1) * 100 };
}
