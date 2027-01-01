/** Read-only NSE candles from your own broker account. Nothing here can place an order. */
import { gunzipSync } from 'node:zlib';
import type { Candle } from '../shared/types.ts';
import { UserError } from './errors.ts';

export type BrokerId = 'upstox' | 'fyers';
type Env = Record<string, string | undefined>;

export const brokerReady = (env: Env = process.env) => ({
  upstox: !!env.UPSTOX_TOKEN,
  fyers: !!(env.FYERS_APP_ID && env.FYERS_ACCESS_TOKEN),
});

const DAY_MS = 86400_000;
/** The date in India, `ago` days back, as yyyy-mm-dd. */
const istDate = (ago: number, now = Date.now()) => new Date(now + 19_800_000 - ago * DAY_MS).toISOString().slice(0, 10);

/** Splits the last `days` into [from, to] pieces of at most `size` days, oldest first. */
export function ranges(days: number, size: number, now = Date.now()): [string, string][] {
  const out: [string, string][] = [];
  for (let ago = 0; ago < days; ago += size) out.unshift([istDate(Math.min(ago + size, days) - 1, now), istDate(ago, now)]);
  return out;
}

// Finished date ranges never change, so each is fetched once an hour at most.
const old = new Map<string, { at: number; data: Promise<any> }>();
let queue: Promise<unknown> = Promise.resolve();

async function request(url: string, authorization: string, name: string, gap: number): Promise<any> {
  // One at a time with a pause: Fyers blocks for a day after repeated rate-limit breaches.
  const turn = queue.then(() => new Promise((done) => setTimeout(done, gap)));
  queue = turn;
  await turn;
  const res = await fetch(url, { headers: { Accept: 'application/json', Authorization: authorization }, signal: AbortSignal.timeout(15_000) }).catch(() => {
    throw new UserError(`Could not reach ${name}. Check your internet connection.`, 502);
  });
  if (res.status === 401 || res.status === 403) throw new UserError(`${name} refused the token. It may have expired: make a new one, put it in .env and restart.`, 401);
  if (res.status === 429) throw new UserError(`${name} rate limit reached. Wait a minute.`, 429);
  if (!res.ok) throw new UserError(`${name} answered with status ${res.status}.`, 502);
  const body: any = await res.json();
  // Fyers can report a failure inside a normal reply. It must not be cached as an empty range.
  if (body?.s === 'error') {
    if ([-8, -15, -16, -17].includes(body.code)) throw new UserError(`${name} refused the token. Make a new one and restart.`, 401);
    throw new UserError(`${name}: ${body.message || 'request failed'}`, 502);
  }
  return body;
}

function cached(url: string, keep: boolean, get: () => Promise<any>) {
  if (!keep) return get();
  const hit = old.get(url);
  if (hit && Date.now() - hit.at < 3_600_000) return hit.data;
  const data = get();
  data.catch(() => old.delete(url));
  old.set(url, { at: Date.now(), data });
  if (old.size > 500) old.delete(old.keys().next().value!);
  return data;
}

const tidy = (bars: Candle[]) => [...new Map(bars.map((b) => [b.time, b])).values()].sort((a, b) => a.time - b.time);
const toBar = ([t, open, high, low, close, volume]: any[]): Candle =>
  ({ time: typeof t === 'number' ? t : Date.parse(t) / 1000, open, high, low, close, volume: volume ?? 0 });

const UPSTOX_INDICES: Record<string, string> = { '^NSEI': 'NSE_INDEX|Nifty 50', '^NSEBANK': 'NSE_INDEX|Nifty Bank' };
let instruments: { at: number; map: Promise<Map<string, string>> } | undefined;

/** Upstox names shares by ISIN; its public instrument file gives the mapping. */
async function upstoxKey(symbol: string): Promise<string> {
  if (UPSTOX_INDICES[symbol]) return UPSTOX_INDICES[symbol];
  if (!symbol.endsWith('.NS')) throw new UserError('Upstox here covers NSE shares, NIFTY 50 and Bank Nifty.');
  if (!instruments || Date.now() - instruments.at > DAY_MS) {
    const map = fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz', { signal: AbortSignal.timeout(30_000) })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const list = JSON.parse(gunzipSync(Buffer.from(await res.arrayBuffer())).toString('utf8'));
        return new Map<string, string>(list.filter((i: any) => i.segment === 'NSE_EQ').map((i: any) => [i.trading_symbol, i.instrument_key]));
      });
    map.catch(() => (instruments = undefined));
    instruments = { at: Date.now(), map };
  }
  const key = (await instruments.map.catch(() => { throw new UserError('Could not read the Upstox instrument list.', 502); })).get(symbol.slice(0, -3));
  if (!key) throw new UserError('Upstox does not list that symbol.', 404);
  return key;
}

async function upstox(symbol: string, minutes: 5 | 60, env: Env, today: boolean): Promise<Candle[]> {
  if (!env.UPSTOX_TOKEN) throw new UserError('Add UPSTOX_TOKEN to .env to use Upstox.');
  const base = 'https://api.upstox.com/v3/historical-candle';
  const key = encodeURIComponent(await upstoxKey(symbol));
  const get = (url: string) => request(url, `Bearer ${env.UPSTOX_TOKEN}`, 'Upstox', 100);
  if (today) return tidy(((await get(`${base}/intraday/${key}/minutes/${minutes}`))?.data?.candles ?? []).map(toBar));
  // 5-minute data is limited to a month a call, hourly to a quarter.
  const urls = ranges(minutes === 5 ? 84 : 364, minutes === 5 ? 28 : 91).map(([from, to]) => `${base}/${key}/minutes/${minutes}/${to}/${from}`);
  const replies = await Promise.all([
    ...urls.map((url, i) => cached(url, i < urls.length - 1, () => get(url))),
    get(`${base}/intraday/${key}/minutes/${minutes}`),
  ]);
  return tidy(replies.flatMap((r) => r?.data?.candles ?? []).map(toBar));
}

const FYERS_INDICES: Record<string, string> = { '^NSEI': 'NSE:NIFTY50-INDEX', '^NSEBANK': 'NSE:NIFTYBANK-INDEX' };

async function fyers(symbol: string, minutes: 5 | 60, env: Env, today: boolean): Promise<Candle[]> {
  if (!env.FYERS_APP_ID || !env.FYERS_ACCESS_TOKEN) throw new UserError('Add FYERS_APP_ID and FYERS_ACCESS_TOKEN to .env to use Fyers.');
  const name = FYERS_INDICES[symbol] ?? (symbol.endsWith('.NS') ? `NSE:${symbol.slice(0, -3)}-EQ` : '');
  if (!name) throw new UserError('Fyers here covers NSE shares, NIFTY 50 and Bank Nifty.');
  // At most 100 days of intraday candles a call.
  const parts = ranges(today ? 1 : minutes === 5 ? 84 : 364, 91);
  const replies = await Promise.all(parts.map(([from, to], i) => {
    const url = `https://api-t1.fyers.in/data/history?symbol=${encodeURIComponent(name)}&resolution=${minutes}&date_format=1&range_from=${from}&range_to=${to}&cont_flag=0`;
    return cached(url, i < parts.length - 1, () => request(url, `${env.FYERS_APP_ID}:${env.FYERS_ACCESS_TOKEN}`, 'Fyers', 1300));
  }));
  return tidy(replies.flatMap((r) => r?.candles ?? []).map(toBar));
}

/** `today` fetches only the current session, for quick price updates. */
export async function brokerBars(source: BrokerId, symbol: string, minutes: 5 | 60, env: Env = process.env, today = false) {
  const bars = await (source === 'upstox' ? upstox : fyers)(symbol, minutes, env, today);
  if (!bars.length) throw new UserError('No intraday data for that symbol.', 404);
  return { bars, name: symbol.replace(/\.NS$/, ''), quoteTime: undefined };
}
