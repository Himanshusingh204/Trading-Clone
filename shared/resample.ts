import { MARKETS, localClock } from './markets.ts';
import type { Candle, MarketId } from './types.ts';

/** Merge bars into `tf`-minute bars anchored at the exchange open. Out-of-session bars are dropped. */
export function resample(bars: Candle[], tf: number, market: MarketId): Candle[] {
  const { open, close } = MARKETS[market];
  const out: Candle[] = [];
  let lastKey = '';
  for (const b of bars) {
    const { day, minute } = localClock(b.time, market);
    if (minute < open || minute >= close) continue;
    const slot = Math.floor((minute - open) / tf);
    const key = `${day}:${slot}`;
    const cur = out[out.length - 1];
    if (key === lastKey && cur) {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume += b.volume;
    } else {
      lastKey = key;
      // A live tick can arrive mid-minute, so drop its seconds as well.
      out.push({ ...b, time: b.time - (minute - open - slot * tf) * 60 - (b.time % 60) });
    }
  }
  return out;
}

/**
 * NSE sets its closing price in an auction. While that ran from 15:15 (3 Aug to 4 Dec 2026), price feeds filled the
 * time with candles that never moved. Nobody could trade them, so they are left out.
 */
export const withoutAuction = (bars: Candle[], market: MarketId): Candle[] =>
  market !== 'IN' ? bars : bars.filter((b) => b.high !== b.low || localClock(b.time, market).minute < 15 * 60 + 15);

/** When a bar stops changing: its length, cut short by the market close. */
export function closeTime(bar: Candle, tf: number, market: MarketId): number {
  const toClose = MARKETS[market].close - localClock(bar.time, market).minute;
  return bar.time + Math.min(tf, toClose) * 60;
}

export function closedOnly(bars: Candle[], tf: number, market: MarketId, now: number): Candle[] {
  let end = bars.length;
  while (end > 0 && closeTime(bars[end - 1], tf, market) > now) end--;
  return bars.slice(0, end);
}

/** Seconds until the forming candle is final, or null outside market hours. */
export function secondsToClose(tf: number, market: MarketId, now: number): number | null {
  const { open, close } = MARKETS[market];
  const { minute } = localClock(now, market);
  if (minute < open || minute >= close) return null;
  const elapsed = (minute - open) * 60 + (now % 60);
  const end = Math.min((Math.floor(elapsed / (tf * 60)) + 1) * tf * 60, (close - open) * 60);
  return end - elapsed;
}
