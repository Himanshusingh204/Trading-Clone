import type { Candle } from './types.ts';

export interface Point { time: number; price: number }
export type Drawing = { type: 'level'; price: number }
  | { type: 'vline' | 'hray'; a: Point }
  | { type: 'trend' | 'ray' | 'extended' | 'arrow' | 'rect' | 'ellipse' | 'fib'; a: Point; b: Point }
  /** `c` sets the other edge of a channel, or where a Fibonacci extension starts. */
  | { type: 'channel' | 'fibext'; a: Point; b: Point; c: Point }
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

/** Targets beyond a move from `a` to `b`, measured from the pullback at `c`. */
export const extensionLevels = (a: number, b: number, c: number) =>
  [0, 0.618, 1, 1.272, 1.618, 2.618].map((ratio) => ({ ratio, price: c + (b - a) * ratio }));

/** Pixels from a point to the line from (x1, y1) to (x2, y2), for picking a drawing with a finger or mouse. */
export function distanceToLine(x: number, y: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / length)) : 0;
  return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
}
