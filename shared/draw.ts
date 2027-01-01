import type { Candle } from './types.ts';

export interface Point { time: number; price: number }
export type Drawing = { type: 'level'; price: number } | { type: 'trend' | 'fib' | 'ray' | 'rect'; a: Point; b: Point }
  | { type: 'vline'; a: Point }
  | { type: 'text'; a: Point; text: string };

/** The bar on this timeframe that contains `time`, or null if it is older than the chart. */
export function snapTime(bars: Candle[], time: number): number | null {
  return bars.findLast((b) => b.time <= time)?.time ?? null;
}

/** The candle on this chart where a 15m back-test fill happened: the first one that reached the price, or the last one. */
export function fillTime(bars: Candle[], time: number, price: number | null): number | null {
  const inside = bars.filter((b) => b.time >= time && b.time < time + 900);
  const hit = price === null ? inside.at(-1) : inside.find((b) => b.low <= price && b.high >= price) ?? inside.at(-1);
  return hit?.time ?? snapTime(bars, time);
}

/** Move from the earlier point to the later one. */
export function measure(bars: Candle[], a: Point, b: Point) {
  const [from, to] = a.time <= b.time ? [a, b] : [b, a];
  const index = (t: number) => bars.findLastIndex((bar) => bar.time <= t);
  return { diff: to.price - from.price, pct: (to.price / from.price - 1) * 100, candles: index(to.time) - index(from.time) };
}
