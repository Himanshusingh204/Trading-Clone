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

export async function binanceBars(pair: string, interval: '5m' | '1h', days: number): Promise<Candle[]> {
  const step = interval === '5m' ? 300_000 : 3_600_000;
  const bars: Candle[] = [];
  let from = Date.now() - days * 86400_000;
  for (let i = 0; i < 12 && from < Date.now(); i++) {
    const res = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${pair}&interval=${interval}&startTime=${from}&limit=1000`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new UserError('Binance did not answer.', 502);
    const rows = (await res.json()) as any[][];
    for (const r of rows) bars.push({ time: r[0] / 1000, open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] });
    if (rows.length < 1000) break;
    from = rows.at(-1)![0] + step;
  }
  if (!bars.length) throw new UserError('No data for that coin.', 404);
  return bars;
}
