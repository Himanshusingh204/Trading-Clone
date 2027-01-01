import { MARKETS, marketOf } from '../shared/markets.ts';
import { demoCandles } from '../shared/demo.ts';
import { dayChange } from '../shared/chartdata.ts';
import { resample, withoutAuction } from '../shared/resample.ts';
import type { Candle, Quote, SymbolData } from '../shared/types.ts';

import { binanceBars, binancePair, binanceQuotes } from './binance.ts';
import { brokerBars } from './brokers.ts';
import { UserError } from './errors.ts';

export { UserError };

export type ProviderId = SymbolData['source'];
export const SYMBOL_RE = /^\^?[A-Z0-9][A-Z0-9&.\-=]{0,19}$/;

async function getJson(url: string, headers: Record<string, string>): Promise<any> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) }).catch(() => {
    throw new UserError('Could not reach the data provider. Check your internet connection.', 502);
  });
  if (res.status === 404) throw new UserError('That symbol was not found.', 404);
  if (res.status === 429) throw new UserError('The data provider is rate limiting. Wait a minute and try again.', 429);
  if (!res.ok) throw new UserError(`The data provider answered with status ${res.status}.`, 502);
  return res.json();
}

async function yahoo(symbol: string, interval: '5m' | '60m', range: string) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${range}`;
  const json = await getJson(url, { 'User-Agent': 'Mozilla/5.0' });
  const result = json?.chart?.result?.[0];
  const q = result?.indicators?.quote?.[0];
  if (!result?.timestamp || !q) throw new UserError('No intraday data for that symbol.', 404);
  const bars: Candle[] = [];
  result.timestamp.forEach((time: number, i: number) => {
    const [open, high, low, close] = [q.open[i], q.high[i], q.low[i], q.close[i]];
    if ([open, high, low, close].some((v) => v === null || v === undefined)) return;
    bars.push({ time, open, high, low, close, volume: q.volume?.[i] ?? 0 });
  });
  const quoteTime = Number(result.meta?.regularMarketTime) || undefined;
  return { bars: withoutAuction(bars, marketOf(symbol)), price: Number(result.meta?.regularMarketPrice) || undefined, quoteTime, name: String(result.meta?.longName ?? result.meta?.shortName ?? symbol) };
}

/** Official US data (IEX feed) with your own free Alpaca keys. */
async function alpaca(symbol: string, timeframe: '5Min' | '1Hour', days: number) {
  const { APCA_API_KEY_ID: id, APCA_API_SECRET_KEY: secret } = process.env;
  if (!id || !secret) throw new UserError('Add APCA_API_KEY_ID and APCA_API_SECRET_KEY to .env to use Alpaca.');
  if (marketOf(symbol) !== 'US') throw new UserError('Alpaca only covers US stocks. Use Yahoo or Demo for India.');
  const start = new Date(Date.now() - days * 86400_000).toISOString();
  const bars: Candle[] = [];
  let page = '';
  // Alpaca's hourly bars start on the clock hour, so ask for 30-minute bars and merge from 9:30.
  const source = timeframe === '1Hour' ? '30Min' : timeframe;
  for (let i = 0; i < 10; i++) {
    const url = `https://data.alpaca.markets/v2/stocks/${encodeURIComponent(symbol)}/bars?timeframe=${source}` +
      `&start=${start}&limit=10000&feed=iex&adjustment=split${page}`;
    const json = await getJson(url, { 'APCA-API-KEY-ID': id, 'APCA-API-SECRET-KEY': secret });
    for (const b of json.bars ?? []) {
      bars.push({ time: Date.parse(b.t) / 1000, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v });
    }
    if (!json.next_page_token) break;
    page = `&page_token=${encodeURIComponent(json.next_page_token)}`;
  }
  if (!bars.length) throw new UserError('No intraday data for that symbol.', 404);
  return { bars, name: symbol, quoteTime: undefined };
}

async function load(symbol: string, source: ProviderId): Promise<SymbolData> {
  const market = marketOf(symbol);
  const base = { symbol, market, source, asOf: Math.floor(Date.now() / 1000) };
  if (source === 'demo') {
    const five = demoCandles(symbol, market, 5, 60, base.asOf - 86400);
    // Hourly history is rebuilt from a longer 5-minute walk so the two series stay consistent.
    const long = demoCandles(symbol, market, 5, 250, base.asOf - 86400);
    return { ...base, name: `${symbol} (demo data)`, five, hour: resample(long, 60, market) };
  }
  if (source === 'upstox' || source === 'fyers') {
    // Brokers only serve India; US symbols keep working through Yahoo and say so in the name.
    if (market !== 'IN') {
      const us = await load(symbol, 'yahoo');
      return { ...us, source, name: us.name.endsWith('(Binance)') ? us.name : `${us.name} (via Yahoo)` };
    }
    const [five, hour] = await Promise.all([brokerBars(source, symbol, 5), brokerBars(source, symbol, 60)]);
    return { ...base, name: five.name, five: resample(withoutAuction(five.bars, market), 5, market), hour: resample(withoutAuction(hour.bars, market), 60, market) };
  }
  const pair = source === 'yahoo' ? binancePair(symbol) : null;
  if (pair) {
    try {
      const [five, hour, quote] = await Promise.all([binanceBars(pair, '5m', 20), binanceBars(pair, '1h', 365), quoteOf(symbol)]);
      return { ...base, quote, name: `${symbol.slice(0, -4)} / USDT (Binance)`, quoteTime: base.asOf, five, hour };
    } catch {
      // Not listed there, or unreachable: Yahoo below still works.
    }
  }
  const [five, hour, quote] = source === 'alpaca'
    ? await Promise.all([alpaca(symbol, '5Min', 85), alpaca(symbol, '1Hour', 365), undefined])
    : await Promise.all([yahoo(symbol, '5m', '60d'), yahoo(symbol, '60m', '1y'), quoteOf(symbol)]);
  // Cleaning here keeps every consumer on in-session, grid-aligned bars.
  return { ...base, quote, name: five.name, quoteTime: five.quoteTime, five: resample(five.bars, 5, market), hour: resample(hour.bars, 60, market) };
}

const cache = new Map<string, { at: number; data: Promise<SymbolData> }>();
const TTL_MS = 10_000;
const MAX_ENTRIES = 50;

export function getSymbol(symbol: string, source: ProviderId): Promise<SymbolData> {
  if (!SYMBOL_RE.test(symbol)) throw new UserError('Symbols look like AAPL, RELIANCE.NS or ^NSEI.');
  if (!['yahoo', 'alpaca', 'demo', 'upstox', 'fyers'].includes(source)) throw new UserError('Unknown data source.');
  if (!MARKETS[marketOf(symbol)]) throw new UserError('Unsupported market.');
  const key = `${source}:${symbol}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  const data = load(symbol, source);
  data.catch(() => cache.delete(key));
  cache.delete(key);
  cache.set(key, { at: Date.now(), data });
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  return data;
}

export interface Latest { bars: Candle[]; quoteTime?: number; price?: number }

const latest = new Map<string, { at: number; data: Promise<Latest> }>();

async function loadLatest(symbol: string, source: ProviderId): Promise<Latest> {
  const market = marketOf(symbol);
  const pair = source !== 'alpaca' ? binancePair(symbol) : null;
  if (pair) return { bars: await binanceBars(pair, '5m', 0.01), quoteTime: Math.floor(Date.now() / 1000) };
  const result: Latest = (source === 'upstox' || source === 'fyers') && market === 'IN'
    ? await brokerBars(source, symbol, 5, process.env, true)
    : source === 'alpaca' ? await alpaca(symbol, '5Min', 5) : await yahoo(symbol, '5m', '1d');
  return { bars: resample(result.bars.slice(-12), 5, market), quoteTime: result.quoteTime, price: result.price };
}

/** Only the newest candles, small enough to ask for every few seconds. */
export function getLatest(symbol: string, source: ProviderId): Promise<Latest> {
  if (!SYMBOL_RE.test(symbol)) throw new UserError('Symbols look like AAPL, RELIANCE.NS or ^NSEI.');
  if (!['yahoo', 'alpaca', 'upstox', 'fyers'].includes(source)) throw new UserError('Unknown data source.');
  const key = `${source}:${symbol}`;
  const hit = latest.get(key);
  if (hit && Date.now() - hit.at < 2500) return hit.data;
  const data = loadLatest(symbol, source);
  data.catch(() => latest.delete(key));
  latest.set(key, { at: Date.now(), data });
  if (latest.size > 50) latest.delete(latest.keys().next().value!);
  return data;
}

const LISTED = new Set(['NSI', 'BSE', 'NMS', 'NYQ', 'NGM', 'NCM', 'PCX', 'ASE', 'BTS']);

export interface Match { symbol: string; name: string }

/** Find a symbol by company name. Unofficial Yahoo endpoint, like the candles. */
export async function searchSymbols(query: string): Promise<Match[]> {
  const q = query.trim().slice(0, 60);
  if (!q) return [];
  const json = await getJson(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=15&newsCount=0`, { 'User-Agent': 'Mozilla/5.0' });
  return (json.quotes ?? [])
    .filter((r: any) => SYMBOL_RE.test(r.symbol) && ((LISTED.has(r.exchange) && ['EQUITY', 'ETF', 'INDEX'].includes(r.quoteType)) ||
      (['CRYPTOCURRENCY', 'FUTURE'].includes(r.quoteType) && marketOf(r.symbol) === 'GL')))
    .slice(0, 6)
    .map((r: any) => ({ symbol: r.symbol, name: String(r.longname ?? r.shortname ?? r.symbol) }));
}

const quoteOf = (symbol: string) => getQuotes([symbol]).then((q): Quote | undefined => q[symbol], () => undefined);

/** Price and day change for many symbols at once, for browsing lists. */
export async function getQuotes(symbols: string[]): Promise<Record<string, Quote>> {
  const wanted = [...new Set(symbols)].filter((s) => SYMBOL_RE.test(s)).slice(0, 60);
  const out: Record<string, Quote> = {};
  // Coin charts come from Binance, so their prices must too.
  const coins = wanted.filter(binancePair);
  if (coins.length) {
    const found = await binanceQuotes(coins.map((s) => binancePair(s)!)).catch(() => null);
    for (const s of coins) if (found?.has(binancePair(s)!)) out[s] = found.get(binancePair(s)!)!;
  }
  // Yahoo's ready-made "change" uses an old close for some symbols, so it is worked out from the daily closes.
  // Futures have no daily closes there; for those its own previous close is right.
  for (const range of ['5d', '1d']) {
    const left = wanted.filter((s) => !out[s]);
    // At most 20 symbols a call.
    for (let i = 0; i < left.length; i += 20) {
      const batch = left.slice(i, i + 20).map(encodeURIComponent).join(',');
      const json = await getJson(`https://query1.finance.yahoo.com/v8/finance/spark?symbols=${batch}&range=${range}&interval=1d`, { 'User-Agent': 'Mozilla/5.0' });
      for (const [symbol, q] of Object.entries<any>(json)) {
        const last = Number(q?.fulldayPrice ?? q?.close?.at(-1));
        const previous = Number(q?.chartPreviousClose);
        const change = range === '5d' ? dayChange(q?.timestamp ?? [], q?.close ?? []) : last > 0 && previous > 0 ? { last, pct: (last / previous - 1) * 100 } : null;
        if (change) out[symbol] = change;
      }
    }
  }
  return out;
}
