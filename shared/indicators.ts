import { localClock } from './markets.ts';
import type { Candle, MarketId } from './types.ts';

/** All functions return an array as long as the input, with NaN during warm-up. */

export function ema(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  const k = 2 / (period + 1);
  let sum = 0;
  let count = 0;
  let prev = NaN;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isNaN(v)) continue;
    if (count < period) {
      sum += v;
      if (++count === period) out[i] = prev = sum / period;
    } else {
      out[i] = prev = prev + k * (v - prev);
    }
  }
  return out;
}

/** Wilder smoothing, used by RSI and ATR. */
function rma(values: number[], period: number, start = 0): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  let avg = 0;
  for (let i = start; i < values.length; i++) {
    const n = i - start + 1;
    if (n <= period) {
      avg += values[i] / period;
      if (n === period) out[i] = avg;
    } else {
      avg = (avg * (period - 1) + values[i]) / period;
      out[i] = avg;
    }
  }
  return out;
}

export function rsi(closes: number[], period = 14): number[] {
  const gains = closes.map((c, i) => (i ? Math.max(c - closes[i - 1], 0) : 0));
  const losses = closes.map((c, i) => (i ? Math.max(closes[i - 1] - c, 0) : 0));
  const g = rma(gains, period, 1);
  const l = rma(losses, period, 1);
  return g.map((up, i) => {
    if (Number.isNaN(up)) return NaN;
    if (up + l[i] === 0) return 50;
    return (100 * up) / (up + l[i]);
  });
}

export function macdHistogram(closes: number[]): number[] {
  const fast = ema(closes, 12);
  const slow = ema(closes, 26);
  const line = fast.map((f, i) => f - slow[i]);
  const signal = ema(line, 9);
  return line.map((v, i) => v - signal[i]);
}

export function atr(bars: Candle[], period = 14): number[] {
  const tr = bars.map((b, i) => {
    if (!i) return b.high - b.low;
    const prev = bars[i - 1].close;
    return Math.max(b.high - b.low, Math.abs(b.high - prev), Math.abs(b.low - prev));
  });
  return rma(tr, period);
}

export function supertrend(bars: Candle[], period = 10, mult = 3): { line: number[]; dir: number[] } {
  const a = atr(bars, period);
  const line = new Array<number>(bars.length).fill(NaN);
  const dir = new Array<number>(bars.length).fill(0);
  let upper = Infinity;
  let lower = -Infinity;
  let trend = 1;
  for (let i = 0; i < bars.length; i++) {
    if (Number.isNaN(a[i])) continue;
    const mid = (bars[i].high + bars[i].low) / 2;
    const prevClose = i ? bars[i - 1].close : bars[i].close;
    const up = mid + mult * a[i];
    const down = mid - mult * a[i];
    upper = up < upper || prevClose > upper ? up : upper;
    lower = down > lower || prevClose < lower ? down : lower;
    if (bars[i].close > upper) trend = 1;
    else if (bars[i].close < lower) trend = -1;
    dir[i] = trend;
    line[i] = trend === 1 ? lower : upper;
  }
  return { line, dir };
}

export function macd(closes: number[]) {
  const fast = ema(closes, 12);
  const slow = ema(closes, 26);
  const line = fast.map((f, i) => f - slow[i]);
  const signal = ema(line, 9);
  return { line, signal, histogram: line.map((v, i) => v - signal[i]) };
}

export function bollinger(closes: number[], period = 20, mult = 2) {
  const mid = closes.map(() => NaN);
  const upper = closes.map(() => NaN);
  const lower = closes.map(() => NaN);
  for (let i = period - 1; i < closes.length; i++) {
    const window = closes.slice(i - period + 1, i + 1);
    const mean = window.reduce((a, b) => a + b, 0) / period;
    const spread = mult * Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / period);
    mid[i] = mean;
    upper[i] = mean + spread;
    lower[i] = mean - spread;
  }
  return { mid, upper, lower };
}

/** Average traded price since the day's open. Indices report no volume, so they have none. */
export function vwap(bars: Candle[], market: MarketId): number[] {
  let day = -1;
  let value = 0;
  let volume = 0;
  return bars.map((b) => {
    const today = localClock(b.time, market).day;
    if (today !== day) {
      day = today;
      value = volume = 0;
    }
    value += ((b.high + b.low + b.close) / 3) * b.volume;
    volume += b.volume;
    return volume ? value / volume : NaN;
  });
}

/** Stochastic %K over `period` bars, smoothed by 3. 0 = bottom of the recent range, 100 = top. */
export function stochastic(bars: Candle[], period = 14): number[] {
  const raw = bars.map((b, i) => {
    if (i + 1 < period) return NaN;
    const window = bars.slice(i + 1 - period, i + 1);
    const low = Math.min(...window.map((x) => x.low));
    const high = Math.max(...window.map((x) => x.high));
    return high > low ? ((b.close - low) / (high - low)) * 100 : 50;
  });
  return raw.map((_, i) => (i < 2 ? NaN : (raw[i] + raw[i - 1] + raw[i - 2]) / 3));
}

/** ADX: how strong a trend is, whichever way it points. Above 25 is usually called trending. */
export function adx(bars: Candle[], period = 14): number[] {
  const up = [0], down = [0], range = [0];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i], p = bars[i - 1];
    const rise = b.high - p.high, fall = p.low - b.low;
    up.push(rise > fall && rise > 0 ? rise : 0);
    down.push(fall > rise && fall > 0 ? fall : 0);
    range.push(Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close)));
  }
  const [u, d, t] = [up, down, range].map((v) => rma(v, period, 1));
  const dx = t.map((v, i) => {
    const plus = u[i] / v, minus = d[i] / v;
    return plus + minus > 0 ? (Math.abs(plus - minus) / (plus + minus)) * 100 : 0;
  });
  return rma(dx, period, period);
}

/** How direct the last `period` moves were: 1 is a straight line, 0 ends where it began. */
export function efficiency(closes: number[], period = 20): number[] {
  return closes.map((c, i) => {
    if (i < period) return NaN;
    let path = 0;
    for (let k = i - period + 1; k <= i; k++) path += Math.abs(closes[k] - closes[k - 1]);
    return path ? Math.abs(c - closes[i - period]) / path : 0;
  });
}

/** Highest high and lowest low of the previous `period` bars: the breakout channel. */
export function donchian(bars: Candle[], period = 20) {
  const pick = (f: (window: Candle[]) => number) => bars.map((_, i) => (i < period ? NaN : f(bars.slice(i - period, i))));
  return { upper: pick((w) => Math.max(...w.map((b) => b.high))), lower: pick((w) => Math.min(...w.map((b) => b.low))) };
}

/** A plain name for the shape of the last closed candle, or null when it is ordinary. */
export function candlePattern(bars: Candle[]): string | null {
  const b = bars.at(-1), p = bars.at(-2);
  if (!b || !p) return null;
  const body = Math.abs(b.close - b.open), size = b.high - b.low;
  if (!(size > 0)) return null;
  const top = b.high - Math.max(b.open, b.close), bottom = Math.min(b.open, b.close) - b.low;
  if (body <= size * 0.1) return 'Doji: buyers and sellers ended about even.';
  const covers = body > Math.abs(p.close - p.open) && Math.max(b.open, b.close) >= Math.max(p.open, p.close) && Math.min(b.open, b.close) <= Math.min(p.open, p.close);
  if (covers && b.close > b.open && p.close < p.open) return 'Bullish engulfing: a rise swallowed the previous fall.';
  if (covers && b.close < b.open && p.close > p.open) return 'Bearish engulfing: a fall swallowed the previous rise.';
  if (bottom >= body * 2 && top <= body) return 'Hammer shape: low prices were rejected.';
  if (top >= body * 2 && bottom <= body) return 'Shooting star shape: high prices were rejected.';
  return null;
}

/** Plain average of the last `period` values. */
export function sma(values: number[], period: number): number[] {
  let sum = 0;
  return values.map((v, i) => {
    sum += v - (i >= period ? values[i - period] : 0);
    return i + 1 >= period ? sum / period : NaN;
  });
}

const typical = (b: Candle) => (b.high + b.low + b.close) / 3;
const highOf = (bars: Candle[]) => bars.reduce((best, b) => Math.max(best, b.high), -Infinity);
const lowOf = (bars: Candle[]) => bars.reduce((best, b) => Math.min(best, b.low), Infinity);

/** Dots that trail the trend and jump to the other side when price crosses them. */
export function parabolicSar(bars: Candle[], step = 0.02, max = 0.2): { line: number[]; dir: number[] } {
  const line = bars.map(() => NaN);
  const dir = bars.map(() => 0);
  if (bars.length < 2) return { line, dir };
  let up = bars[1].close >= bars[0].close;
  let sar = up ? bars[0].low : bars[0].high;
  let extreme = up ? bars[0].high : bars[0].low;
  let speed = step;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    sar += speed * (extreme - sar);
    // The dot may never be inside the last two candles.
    const inside = [bars[i - 1], bars[Math.max(0, i - 2)]];
    sar = up ? Math.min(sar, ...inside.map((x) => x.low)) : Math.max(sar, ...inside.map((x) => x.high));
    if (up ? b.low < sar : b.high > sar) {
      up = !up;
      sar = extreme;
      extreme = up ? b.high : b.low;
      speed = step;
    } else if (up ? b.high > extreme : b.low < extreme) {
      extreme = up ? b.high : b.low;
      speed = Math.min(max, speed + step);
    }
    line[i] = sar;
    dir[i] = up ? 1 : -1;
  }
  return { line, dir };
}

/** Ichimoku cloud. The two leading lines are shown where they apply, 26 candles after they are worked out. */
export function ichimoku(bars: Candle[]) {
  const middle = (period: number) => bars.map((_, i) => {
    if (i + 1 < period) return NaN;
    const window = bars.slice(i + 1 - period, i + 1);
    return (highOf(window) + lowOf(window)) / 2;
  });
  const conversion = middle(9);
  const base = middle(26);
  const long = middle(52);
  const ahead = (values: number[]) => bars.map((_, i) => (i < 26 ? NaN : values[i - 26]));
  return { conversion, base, spanA: ahead(conversion.map((v, i) => (v + base[i]) / 2)), spanB: ahead(long) };
}

/** A channel of 2 ATR around the 20 average. */
export function keltner(bars: Candle[], period = 20, mult = 2) {
  const mid = ema(bars.map((b) => b.close), period);
  const range = atr(bars, period);
  return { mid, upper: mid.map((v, i) => v + mult * range[i]), lower: mid.map((v, i) => v - mult * range[i]) };
}

/** Commodity Channel Index: beyond +100 or -100 the price is far from its recent average. */
export function cci(bars: Candle[], period = 20): number[] {
  const prices = bars.map(typical);
  const mean = sma(prices, period);
  return prices.map((p, i) => {
    if (Number.isNaN(mean[i])) return NaN;
    const spread = prices.slice(i + 1 - period, i + 1).reduce((sum, v) => sum + Math.abs(v - mean[i]), 0) / period;
    return spread ? (p - mean[i]) / (0.015 * spread) : 0;
  });
}

/** Williams %R: 0 is the top of the recent range, -100 the bottom. */
export function williamsR(bars: Candle[], period = 14): number[] {
  return bars.map((b, i) => {
    if (i + 1 < period) return NaN;
    const window = bars.slice(i + 1 - period, i + 1);
    const high = highOf(window);
    const low = lowOf(window);
    return high > low ? ((high - b.close) / (high - low)) * -100 : -50;
  });
}

/** On-balance volume: volume added on a rise, taken away on a fall. */
export function obv(bars: Candle[]): number[] {
  let total = 0;
  return bars.map((b, i) => (total += i ? Math.sign(b.close - bars[i - 1].close) * b.volume : 0));
}

/** Money Flow Index: RSI that also weighs volume. Above 80 is hot, below 20 is cold. */
export function mfi(bars: Candle[], period = 14): number[] {
  const prices = bars.map(typical);
  const flow = (i: number, way: number) => (i && Math.sign(prices[i] - prices[i - 1]) === way ? prices[i] * bars[i].volume : 0);
  return bars.map((_, i) => {
    if (i < period) return NaN;
    let up = 0;
    let down = 0;
    for (let k = i - period + 1; k <= i; k++) {
      up += flow(k, 1);
      down += flow(k, -1);
    }
    return up + down ? (100 * up) / (up + down) : NaN;
  });
}

/** Floor-trader pivot points from one finished day. */
export function pivots({ high, low, close }: { high: number; low: number; close: number }) {
  const p = (high + low + close) / 3;
  return { r2: p + (high - low), r1: 2 * p - low, p, s1: 2 * p - high, s2: p - (high - low) };
}

/** High, low and close of the exchange day before the newest candle, or null if the chart holds only one day. */
export function previousDay(bars: Candle[], market: MarketId) {
  const day = (b: Candle) => localClock(b.time, market).day;
  const last = bars.at(-1);
  if (!last) return null;
  const end = bars.findLastIndex((b) => day(b) < day(last));
  if (end < 0) return null;
  const before = bars.filter((b) => day(b) === day(bars[end]));
  return { high: highOf(before), low: lowOf(before), close: bars[end].close };
}
