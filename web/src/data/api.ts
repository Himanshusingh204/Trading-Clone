import type { CoachReport } from '../../../shared/coach.ts';
import type { RecordStatus } from '../pages/long-test.ts';
import type { Candle, Quote, SymbolData } from '../../../shared/types.ts';

// A "+" in a link is read as a space, and keys made by a host can hold one.
const fromLink = new URLSearchParams(location.hash.slice(1)).get('key')?.replaceAll(' ', '+');
if (fromLink) {
  localStorage.setItem('accessKey', fromLink);
  history.replaceState(null, '', location.pathname);
}

/** A broker's first load is queued one request at a time, so it can take most of a minute. */
const LIMIT_MS = 90_000;
/** A model on your own PC can take several minutes. */
const COACH_LIMIT_MS = 600_000;

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const key = localStorage.getItem('accessKey');
  if (key) headers.set('x-access-key', key);
  // Without a time limit one hung request would stop the live prices for good.
  const limit = path === '/api/coach' ? COACH_LIMIT_MS : LIMIT_MS;
  const send = () => fetch(path, { ...init, headers, signal: AbortSignal.timeout(limit) });
  // A read is safe to ask for twice, which covers a phone changing networks.
  const res = await send().catch((error) => (init.method || error.name === 'TimeoutError' ? Promise.reject(error) : send())).catch(() => {
    throw new Error('The Sangam server is not answering. Is it still running?');
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? `Request failed (${res.status}).`), { status: res.status });
  return body as T;
}

export interface Config { provider: SymbolData['source']; ai: 'gemini' | 'ollama' | 'anthropic' | 'claude-cli'; aiReady: boolean; brokers: { upstox: boolean; fyers: boolean }; alpaca: boolean }
export const getConfig = () => call<Config>('/api/config');

export const findSymbols = (text: string) => call<{ symbol: string; name: string }[]>(`/api/search?q=${encodeURIComponent(text)}`);

const FRESH_MS = 60_000;
const recent = new Map<string, { at: number; data: SymbolData }>();

export async function getCandles(symbol: string, source: string): Promise<SymbolData> {
  const data = await call<SymbolData>(`/api/candles?symbol=${encodeURIComponent(symbol)}&source=${source}`);
  const key = `${source}:${symbol}`;
  recent.delete(key);
  recent.set(key, { at: Date.now(), data });
  if (recent.size > 40) recent.delete(recent.keys().next().value!);
  return data;
}

/** Candles this page already fetched in the last minute, so opening a stock from the list is instant. */
export function recentCandles(symbol: string, source: string): SymbolData | null {
  const kept = recent.get(`${source}:${symbol}`);
  return kept && Date.now() - kept.at < FRESH_MS ? kept.data : null;
}

export const getLatest = (symbol: string, source: string) =>
  call<{ bars: Candle[]; quoteTime?: number; price?: number }>(`/api/latest?symbol=${encodeURIComponent(symbol)}&source=${source}`);

/** The long test, or null on a public host. */
export const getRecord = () => call<RecordStatus | null>('/api/record');
export const startRecord = () => call<RecordStatus | null>('/api/record', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });

export const askCoach = (body: object) =>
  call<CoachReport>('/api/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const getQuotes = (symbols: readonly string[]) =>
  call<Record<string, Quote>>(`/api/quotes?symbols=${encodeURIComponent(symbols.join(','))}`);
