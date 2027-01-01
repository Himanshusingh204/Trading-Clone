/** Coin candles from Binance's public market-data host: official, free, no key. */
import type { Candle, Quote } from '../shared/types.ts';
import { UserError } from './errors.ts';

export const binancePair = (symbol: string) => (/^[A-Z0-9]+-USD$/.test(symbol) ? `${symbol.slice(0, -4)}USDT` : null);

/** Price and 24-hour change, the same figures Binance shows. */
export async function binanceQuotes(pairs: string[]): Promise<Map<string, Quote>> {
  const res = await fetch(`https://data-api.binance.vision/api/v3/ticker/24hr?type=MINI&symbols=${encodeURIComponent(JSON.stringify(pairs))}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new UserError('Binance did not answer.', 502);
  return new Map(((await res.json()) as any[]).map((r) => [r.symbol, { last: +r.lastPrice, pct: (+r.lastPrice / +r.openPrice - 1) * 100 }]));
}

/** Full pages never change again, so each is downloaded once. */
const pages = new Map<string, Promise<Candle[]>>();
const MAX_PAGES = 300;
const PAGE = 1000;

async function page(pair: string, interval: string, start: number, end: number): Promise<Candle[]> {
  const res = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${pair}&interval=${interval}&startTime=${start}&endTime=${end - 1}&limit=${PAGE}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new UserError('Binance did not answer.', 502);
  return ((await res.json()) as any[][]).map((r) => ({ time: r[0] / 1000, open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] }));
}

/** All pages are asked for at once: one after the other took several seconds. */
export async function binanceBars(pair: string, interval: '5m' | '1h', days: number): Promise<Candle[]> {
  const span = (interval === '5m' ? 300_000 : 3_600_000) * PAGE;
  const now = Date.now();
  const from = now - days * 86400_000;
  const wanted: Promise<Candle[]>[] = [];
  for (let start = Math.floor(from / span) * span; start < now; start += span) {
    const key = `${pair}:${interval}:${start}`;
    const kept = pages.get(key);
    if (kept) {
      wanted.push(kept);
      continue;
    }
    const asked = page(pair, interval, start, start + span);
    wanted.push(asked);
    // A minute of slack, so the page's last candle is surely final.
    if (start + span + 60_000 < now) {
      pages.set(key, asked);
      asked.catch(() => pages.delete(key));
      if (pages.size > MAX_PAGES) pages.delete(pages.keys().next().value!);
    }
  }
  // Copies, because callers change the newest candles in place.
  const bars = (await Promise.all(wanted)).flat().filter((b) => b.time * 1000 >= from).map((b) => ({ ...b }));
  if (!bars.length) throw new UserError('No data for that coin.', 404);
  return bars;
}
