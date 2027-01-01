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
