import { MARKETS, tzOffset } from './markets.ts';
import type { Candle, MarketId } from './types.ts';

/** Seeded random walk on exchange hours, so the app and tests work with no network. Not real prices. */
export function demoCandles(seed: string, market: MarketId, tf: number, days: number, end = 1_790_000_000): Candle[] {
  let state = 2166136261;
  for (const ch of seed) state = Math.imul(state ^ ch.charCodeAt(0), 16777619) >>> 0;
  const rand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const { open, close } = MARKETS[market];
  const sessions: number[] = [];
  for (let day = Math.floor(end / 86400); sessions.length < days; day--) {
    const weekday = new Date(day * 86400_000).getUTCDay();
    if (weekday !== 0 && weekday !== 6) sessions.unshift(day);
  }

  const out: Candle[] = [];
  let price = 100 + rand() * 900;
  let drift = 0;
  for (const day of sessions) {
    drift = (rand() - 0.5) * 0.0006;
    for (let minute = open; minute < close; minute += tf) {
      const local = day * 86400 + minute * 60;
      const time = local - tzOffset(local, market);
      const o = price;
      const c = o * (1 + drift + (rand() - 0.5) * 0.006);
      const wick = o * 0.002;
      out.push({
        time, open: o, close: c,
        high: Math.max(o, c) + rand() * wick,
        low: Math.min(o, c) - rand() * wick,
        volume: Math.round(1000 + rand() * 9000),
      });
      price = c;
    }
  }
  return out;
}
