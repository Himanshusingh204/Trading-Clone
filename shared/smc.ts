// Smart Money Concepts, written as exact rules so they can be back-tested.
// These find entries on one timeframe; signal.ts adds the 4h and 1h direction and the exits.
// Traders define these ideas in different ways; the rules below are one fixed, simple reading of them.
import { atr } from './indicators.ts';
import type { Candle, Side } from './types.ts';

export const SMC_RULES = {
  ob: {
    name: 'Order block retest',
    text: [
      'Price closes beyond the last swing point (a break of structure).',
      'The order block is the last opposite candle before that break.',
      'Entry: price comes back into the block and the candle closes in the trend direction.',
      'Stop: just beyond the block.',
    ],
  },
  fvg: {
    name: 'Fair value gap retest',
    text: [
      'After a break of structure, a fast move leaves a gap between the first and third candle.',
      'Entry: price comes back into the gap and the candle closes in the trend direction.',
      'Stop: just beyond the gap.',
    ],
  },
  sweep: {
    name: 'Liquidity sweep reversal',
    text: [
      'Price pokes beyond a swing point, where many stops sit.',
      'Entry: the same candle closes back inside, against the poke.',
      'Stop: just beyond the tip of the poke.',
    ],
  },
} as const;
export type SmcId = keyof typeof SMC_RULES;

/** Every entry rule that can be picked. The reversal rule lives in reversal.ts. */
export const RULES = {
  ...SMC_RULES,
  reversal: {
    name: 'Trend reversal',
    text: [
      'Price pokes beyond a swing point at the lowest or highest price of 60 candles, and closes back inside.',
      'RSI at the tip is stretched: 35 or less at a low, 65 or more at a high.',
      'Entry: within 16 candles, a candle closes beyond the last swing point on the other side (CHoCH).',
      'Stop: just beyond the tip of the poke.',
    ],
  },
} as const;
export type RuleId = keyof typeof RULES;
export const RULE_IDS = Object.keys(RULES) as RuleId[];

export const SMC_IDS = Object.keys(SMC_RULES) as SmcId[];

const PIVOT = 3; // candles on each side that make a swing point
const ZONE_LIFE = 40; // candles before an untouched zone is forgotten

export interface Zone { side: Side; low: number; high: number; from: number; born: number; stop: number }
/** `level` is what price reacted to: a zone, or a single price for a sweep. */
export interface SmcOrder { side: Side; stopDist: number; stop: number; level: Level }
export interface Level { low: number; high: number; from: number }

/** What the rules saw, for drawing. Times are candle open times. */
export interface SmcMap {
  /** `to` is null while the zone can still give an entry. */
  zones: { kind: 'ob' | 'fvg'; side: Side; low: number; high: number; from: number; to: number | null }[];
  /** A close beyond a swing point. `change` means it went against the earlier direction. */
  breaks: { side: Side; price: number; from: number; to: number; change: boolean }[];
  sweeps: { side: Side; price: number; from: number; to: number }[];
}

/** Walks the candles once, using only what was known at each close. */
export function smc(bars: Candle[], id: SmcId): { orders: (SmcOrder | null)[]; zones: Zone[]; swings: { high?: number; low?: number }; trends: (Side | null)[]; map: SmcMap } {
  const range = atr(bars);
  const orders: (SmcOrder | null)[] = [];
  /** Direction of the last break of structure at each candle. Not tracked by the sweep rule. */
  const trends: (Side | null)[] = [];
  const zones: Partial<Record<Side, Zone>> = {};
  const map: SmcMap = { zones: [], breaks: [], sweeps: [] };
  let swingHigh: { price: number; time: number; broken: boolean; swept: boolean } | undefined;
  let swingLow: typeof swingHigh;
  let trend: Side | null = null;

  bars.forEach((bar, i) => {
    orders.push(null);
    trends.push(trend);
    const a = range[i];

    // A swing point is only known once PIVOT candles after it have closed.
    const j = i - PIVOT;
    if (j >= PIVOT) {
      const before = bars.slice(j - PIVOT, j);
      const after = bars.slice(j + 1, i + 1);
      // Strictly beyond the earlier candles, so a flat stretch does not count as a swing.
      const { high, low, time } = bars[j];
      if (before.every((b) => b.high < high) && after.every((b) => b.high <= high)) swingHigh = { price: high, time, broken: false, swept: false };
      if (before.every((b) => b.low > low) && after.every((b) => b.low >= low)) swingLow = { price: low, time, broken: false, swept: false };
    }
    if (!(a > 0)) return;
    /** Forgets the zone on this side; the drawing ends here. */
    const drop = (side: Side) => {
      if (!zones[side]) return;
      delete zones[side];
      map.zones.findLast((z) => z.side === side)!.to = bar.time;
    };

    const order = (side: Side, stop: number, { low, high, from }: Level) => {
      // A very close stop would be eaten by costs and noise, so it is at least half an average candle.
      const stopDist = Math.max(side === 'long' ? bar.close - stop : stop - bar.close, 0.5 * a);
      orders[i] = { side, stopDist, stop: side === 'long' ? bar.close - stopDist : bar.close + stopDist, level: { low, high, from } };
    };

    if (id === 'sweep') {
      if (swingLow && !swingLow.swept && bar.low < swingLow.price && bar.close > swingLow.price && bar.close > bar.open) {
        swingLow.swept = true;
        map.sweeps.push({ side: 'long', price: swingLow.price, from: swingLow.time, to: bar.time });
        order('long', bar.low - 0.1 * a, { low: swingLow.price, high: swingLow.price, from: swingLow.time });
      } else if (swingHigh && !swingHigh.swept && bar.high > swingHigh.price && bar.close < swingHigh.price && bar.close < bar.open) {
        swingHigh.swept = true;
        map.sweeps.push({ side: 'short', price: swingHigh.price, from: swingHigh.time, to: bar.time });
        order('short', bar.high + 0.1 * a, { low: swingHigh.price, high: swingHigh.price, from: swingHigh.time });
      }
      return;
    }

    // Was an earlier zone touched by this candle?
    for (const side of ['long', 'short'] as const) {
      const zone = zones[side];
      if (!zone) continue;
      const long = side === 'long';
      if ((long ? bar.close < zone.low : bar.close > zone.high) || i - zone.born > ZONE_LIFE) {
        drop(side);
        continue;
      }
      const touched = long ? bar.low <= zone.high : bar.high >= zone.low;
      const rejected = long ? bar.close > bar.open : bar.close < bar.open;
      if (trend === side && touched && rejected) {
        drop(side);
        order(side, zone.stop, zone);
      }
    }

    // Break of structure: a close beyond the last swing point.
    let broke: Side | null = null;
    const before = trend;
    if (swingHigh && !swingHigh.broken && bar.close > swingHigh.price) {
      swingHigh.broken = true;
      broke = trend = 'long';
    } else if (swingLow && !swingLow.broken && bar.close < swingLow.price) {
      swingLow.broken = true;
      broke = trend = 'short';
    }
    trends[i] = trend;
    if (broke) {
      const swing = broke === 'long' ? swingHigh! : swingLow!;
      map.breaks.push({ side: broke, price: swing.price, from: swing.time, to: bar.time, change: before !== null && before !== broke });
    }

    const zone = (side: Side, low: number, high: number, from: number) => {
      drop(side);
      map.zones.push({ kind: id, side, low, high, from, to: null });
      zones[side] = { side, low, high, from, born: i, stop: side === 'long' ? low - 0.1 * a : high + 0.1 * a };
    };
    if (id === 'ob' && broke) {
      for (let k = i - 1; k >= Math.max(0, i - 10); k--) {
        const b = bars[k];
        if (broke === 'long' ? b.close < b.open : b.close > b.open) {
          zone(broke, b.low, b.high, b.time);
          break;
        }
      }
    }
    if (id === 'fvg' && i >= 2) {
      const first = bars[i - 2];
      if (trend === 'long' && bar.low - first.high >= 0.25 * a) zone('long', first.high, bar.low, first.time);
      if (trend === 'short' && first.low - bar.high >= 0.25 * a) zone('short', bar.high, first.low, first.time);
    }
  });

  // Only zones that agree with the present trend can still give an entry.
  const swings = { high: swingHigh && !swingHigh.swept ? swingHigh.price : undefined, low: swingLow && !swingLow.swept ? swingLow.price : undefined };
  return { orders, zones: Object.values(zones).filter((z) => z.side === trend), swings, trends, map };
}

export interface SmcPicture extends SmcMap {
  /** Direction of the last break of structure. */
  side: Side | null;
  /** The nearest swing points nobody has taken out yet, where stops are likely to sit. */
  swings: { high?: number; low?: number };
}

/** Everything the chosen rule looks at on one timeframe. Breaks of structure are always included. */
export function picture(bars: Candle[], rule: 'all' | RuleId): SmcPicture {
  const on = (id: SmcId) => rule === 'all' || rule === id;
  const ob = smc(bars, 'ob');
  const sweep = smc(bars, 'sweep');
  return {
    zones: [...(on('ob') ? ob.map.zones : []), ...(on('fvg') ? smc(bars, 'fvg').map.zones : [])],
    breaks: ob.map.breaks,
    sweeps: on('sweep') ? sweep.map.sweeps : [],
    side: ob.trends.at(-1) ?? null,
    swings: sweep.swings,
  };
}
