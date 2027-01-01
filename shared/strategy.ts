import { atr, ema, macdHistogram, rsi, supertrend } from './indicators.ts';
import type { Timeframe } from './markets.ts';
import { resample } from './resample.ts';
import type { Candle, Feed, MarketId, Side } from './types.ts';

const MIN_BARS = 30;

export interface Reading {
  score: number;
  checks: { label: string; vote: number }[];
  rsi: number;
  atr: number;
}

/**
 * Five independent votes per bar, each -1, 0 or +1, scaled to -100..100.
 * Indicators that have not warmed up vote 0.
 */
function readings(bars: Candle[]): (Reading | null)[] {
  const closes = bars.map((b) => b.close);
  const e20 = ema(closes, 20);
  const e50 = ema(closes, 50);
  const e200 = ema(closes, 200);
  const r = rsi(closes);
  const hist = macdHistogram(closes);
  const st = supertrend(bars);
  const range = atr(bars);
  const sign = (v: number) => (Number.isNaN(v) ? 0 : Math.sign(v));

  return bars.map((_, i) => {
    if (i + 1 < MIN_BARS) return null;
    const c = closes[i];
    const checks = [
      { label: 'EMA 20 vs EMA 50', vote: sign(e20[i] - e50[i]) },
      { label: 'Price vs EMA 200', vote: sign(c - e200[i]) },
      { label: 'Supertrend (10, 3)', vote: st.dir[i] },
      { label: 'MACD histogram', vote: sign(hist[i]) },
      // RSI between 45 and 55 is noise, so it abstains.
      { label: 'RSI 14', vote: r[i] > 55 ? 1 : r[i] < 45 ? -1 : 0 },
    ];
    const score = (checks.reduce((s, x) => s + x.vote, 0) / checks.length) * 100;
    return { score, checks, rsi: r[i], atr: range[i] };
  });
}

export const scoreSeries = (bars: Candle[]): number[] => readings(bars).map((x) => x?.score ?? NaN);

export function buildFrames(feed: Feed, market: MarketId): Record<Timeframe, Candle[]> {
  const from = (src: Candle[], tf: number) => resample(src, tf, market);
  return {
    240: from(feed.hour, 240), 60: from(feed.hour, 60), 30: from(feed.five, 30),
    15: from(feed.five, 15), 10: from(feed.five, 10), 5: from(feed.five, 5),
  };
}

export const readFrames = (bars: Candle[]) => readings(bars);

export interface Plan {
  side: Side;
  entry: number;
  stop: number;
  target1: number;
  target2: number;
  /** Sell half at target1, move the stop to entry, and aim for target2 with the rest. */
  half?: boolean;
  /** Levels to wait for, not a trade that is on now. */
  pending?: boolean;
}

/** Shares to trade so that hitting the stop loses at most `riskPct` of capital. No leverage. */
export function sizePosition(capital: number, riskPct: number, entry: number, stop: number, step = 1) {
  const perShare = Math.abs(entry - stop);
  const qty = perShare > 0 && entry > 0
    ? Math.max(0, Math.floor(Math.min((capital * riskPct) / 100 / perShare, capital / entry) / step + 1e-9) / Math.round(1 / step))
    : 0;
  return { qty, risk: qty * perShare, cost: qty * entry };
}
