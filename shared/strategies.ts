/** Simple textbook rules on 15m candles, so they can be compared on the same stock, fills and costs. */
import { atr, ema, macdHistogram, rsi, supertrend } from './indicators.ts';
import { simulate, type Order } from './backtest.ts';
import { localClock } from './markets.ts';
import { buildFrames } from './strategy.ts';
import type { Candle, Feed, MarketId, Side } from './types.ts';

const STOP_ATR = 1.5;
const TARGET_R = 1.5;

type Rule = (bars: Candle[]) => (Side | null)[];

const cross = (a: number[], b: number[]) => a.map((v, i): Side | null =>
  i > 0 && v > b[i] && a[i - 1] <= b[i - 1] ? 'long' : i > 0 && v < b[i] && a[i - 1] >= b[i - 1] ? 'short' : null);

export const STRATEGIES: Record<string, Rule> = {
  'EMA 20/50 cross': (bars) => { const c = bars.map((b) => b.close); return cross(ema(c, 20), ema(c, 50)); },
  'RSI bounce (30/70)': (bars) => rsi(bars.map((b) => b.close)).map((v, i, all) =>
    all[i - 1] < 30 && v >= 30 ? 'long' : all[i - 1] > 70 && v <= 70 ? 'short' : null),
  'MACD cross': (bars) => { const h = macdHistogram(bars.map((b) => b.close)); return cross(h, h.map(() => 0)); },
  'Supertrend flip': (bars) => { const { dir } = supertrend(bars); return cross(dir, dir.map(() => 0)); },
};

export interface Score { trades: number; pct: number }
export interface Comparison { name: string; earlier: Score; later: Score }

const total = (trades: { pct: number }[]): Score =>
  ({ trades: trades.length, pct: (trades.reduce((equity, t) => equity * (1 + t.pct / 100), 1) - 1) * 100 });

/** Each rule on the first 70% of the history and again on the last 30%, which it was not picked on. */
export function compare(feed: Feed, market: MarketId, costPct: number): Comparison[] {
  const bars = buildFrames(feed, market)[15];
  const range = atr(bars);
  const day = bars.map((b) => localClock(b.time, market).day);
  const split = bars[Math.floor(bars.length * 0.7)]?.time ?? 0;
  return Object.entries(STRATEGIES).map(([name, rule]) => {
    const orders = rule(bars).map((side, i): Order | null => (side && range[i] > 0 ? { side, stopDist: range[i] * STOP_ATR, rr: TARGET_R } : null));
    const trades = simulate(bars, orders, costPct, (i) => i + 1 < bars.length && day[i + 1] !== day[i]);
    return { name, earlier: total(trades.filter((t) => t.entryTime < split)), later: total(trades.filter((t) => t.entryTime >= split)) };
  });
}
