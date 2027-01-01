// The trend reversal rule. Unlike the other rules it trades against the move that came before,
// so it does not need 4h and 1h to agree. Exact text in docs/STRATEGY.md.
import { atr, rsi } from './indicators.ts';
import { smc, type SmcOrder } from './smc.ts';
import type { Candle, Side } from './types.ts';

/** The poke must be the lowest or highest price of this many candles. */
export const LOOKBACK = 60;
/** RSI at a low must be this or less. At a high it must be 100 minus this or more. */
export const STRETCHED = 35;
/** Candles the break may take after the poke. */
const PATIENCE = 16;

/** A confirmed reversal. Times are candle open times. */
export interface Turn {
  side: Side;
  /** The swing point that was poked through, and when it formed. */
  level: number;
  from: number;
  /** The lowest or highest price of the poke. */
  tip: number;
  time: number;
  rsi: number;
  /** The candle that closed beyond `broke`, the last swing point on the other side. */
  confirmed: number;
  broke: number;
}

/** A poke that has not been confirmed yet. `needs` is the price a candle must close beyond. */
export interface Forming { side: Side; level: number; tip: number; rsi: number; stretched: boolean; needs?: number; stop: number }

export interface ReversalOrder extends SmcOrder { rsi: number; broke: number }

/** Walks the candles using only what was known at each close. */
export function reversal(bars: Candle[]): { orders: (ReversalOrder | null)[]; turns: Turn[]; forming: Forming | null } {
  const { sweeps } = smc(bars, 'sweep').map;
  const structure = smc(bars, 'ob');
  const index = new Map(bars.map((b, i) => [b.time, i]));
  const range = atr(bars);
  const strength = rsi(bars.map((b) => b.close));

  /** The newest poke on this side as seen when candle `i` closed, if it was a new extreme. */
  const poke = (side: Side, i: number) => {
    const long = side === 'long';
    const sweep = sweeps.findLast((s) => s.side === side && s.to <= bars[i].time);
    const start = sweep ? index.get(sweep.to)! : -1;
    if (!sweep || i - start > PATIENCE || !(range[i] > 0)) return null;
    let at = start;
    for (let k = start; k <= i; k++) if (long ? bars[k].low < bars[at].low : bars[k].high > bars[at].high) at = k;
    const tip = long ? bars[at].low : bars[at].high;
    if (!bars.slice(Math.max(0, at - LOOKBACK), at).every((b) => (long ? b.low >= tip : b.high <= tip))) return null;
    const stretched = long ? strength[at] <= STRETCHED : strength[at] >= 100 - STRETCHED;
    return { side, level: sweep.price, from: sweep.from, start, tip, time: bars[at].time, rsi: strength[at], stretched, stop: long ? tip - 0.1 * range[i] : tip + 0.1 * range[i] };
  };

  const orders: (ReversalOrder | null)[] = bars.map(() => null);
  const turns: Turn[] = [];
  for (const { side, price, to, change } of structure.map.breaks) {
    const i = index.get(to)!;
    const p = change ? poke(side, i) : null;
    if (!p?.stretched) continue;
    const dir = side === 'long' ? 1 : -1;
    const stopDist = Math.max(dir * (bars[i].close - p.stop), 0.5 * range[i]);
    orders[i] = { side, stopDist, stop: bars[i].close - dir * stopDist, level: { low: p.level, high: p.level, from: p.from }, rsi: p.rsi, broke: price };
    turns.push({ side, level: p.level, from: p.from, tip: p.tip, time: p.time, rsi: p.rsi, confirmed: to, broke: price });
  }

  // Still waiting for its break: structure points the other way and nothing has confirmed it since.
  const last = bars.length - 1;
  const trend = structure.trends.at(-1);
  const p = trend ? poke(trend === 'long' ? 'short' : 'long', last) : null;
  if (!p) return { orders, turns, forming: null };
  const swing = p.side === 'long' ? structure.swings.high : structure.swings.low;
  const used = structure.map.breaks.some((b) => b.side === p.side && b.price === swing);
  return { orders, turns, forming: { side: p.side, level: p.level, tip: p.tip, rsi: p.rsi, stretched: p.stretched, stop: p.stop, needs: used ? undefined : swing } };
}
