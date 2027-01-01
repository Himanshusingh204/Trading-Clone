// The higher-timeframe view: which way 4h and 1h point, or whether the market is going sideways.
import { efficiency } from './indicators.ts';
import { closeTime } from './resample.ts';
import { smc } from './smc.ts';
import { buildFrames, scoreSeries } from './strategy.ts';
import type { Feed, MarketId, Side } from './types.ts';

/** A timeframe counts as trending from this score, out of 100. */
export const TREND_SCORE = 40;
/** Share of the last 20 one-hour moves that went one way. Below this the market is sideways. */
export const MIN_MOVEMENT = 0.2;

export interface View {
  /** Set only when structure and indicators agree. */
  side: Side | null;
  /** Direction of the last break of structure. */
  structure: Side | null;
  score: number;
}

export interface Bias {
  /** The only direction a trade may take now. Null means stay out. */
  side: Side | null;
  state: 'trend' | 'sideways' | 'mixed' | 'no history';
  h4: View | null;
  h1: View | null;
  /** 0 is pure back and forth, 1 a straight line. */
  movement: number;
  reason: string;
}

const word = (side: Side | null) => (side === 'long' ? 'up' : side === 'short' ? 'down' : 'unclear');

/** Returns a function giving the view at any moment, from candles that had closed by then. */
export function biasReader(feed: Feed, market: MarketId): (now: number) => Bias {
  const frames = buildFrames(feed, market);
  const prepare = (tf: 240 | 60) => {
    const bars = frames[tf];
    return { closes: bars.map((b) => closeTime(b, tf, market)), scores: scoreSeries(bars), trends: smc(bars, 'ob').trends, bars };
  };
  const big = prepare(240);
  const mid = prepare(60);
  const moves = efficiency(mid.bars.map((b) => b.close));

  /** Index of the last candle closed at `now`, or -1. */
  const lastClosed = (closes: number[], now: number) => {
    let lo = 0;
    let hi = closes.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (closes[m] <= now) lo = m + 1;
      else hi = m;
    }
    return lo - 1;
  };
  const view = (f: typeof big, i: number): View | null => {
    const score = f.scores[i];
    if (i < 0 || Number.isNaN(score)) return null;
    const structure = f.trends[i];
    const agrees = structure === 'long' ? score >= TREND_SCORE : structure === 'short' && score <= -TREND_SCORE;
    return { side: agrees ? structure : null, structure, score };
  };

  return (now) => {
    const at = lastClosed(mid.closes, now);
    const h4 = view(big, lastClosed(big.closes, now));
    const h1 = view(mid, at);
    const movement = moves[at] ?? NaN;
    const none = (state: Bias['state'], reason: string): Bias => ({ side: null, state, h4, h1, movement, reason });
    if (!h4 || !h1 || Number.isNaN(movement)) return none('no history', 'Not enough 4h and 1h history to judge direction.');
    if (movement < MIN_MOVEMENT) return none('sideways', 'The market is going sideways: 1h moves back and forth without getting anywhere. No entry for now.');
    if (!h4.side || h4.side !== h1.side) return none('mixed', `4h is ${word(h4.side)} and 1h is ${word(h1.side)}. Wait until both point the same way.`);
    return { side: h4.side, state: 'trend', h4, h1, movement, reason: `4h and 1h both point ${word(h4.side)}, so only ${h4.side === 'long' ? 'Buy' : 'Sell'} entries count.` };
  };
}
