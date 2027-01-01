import type { CoachReport } from '../../shared/coach.ts';
import type { Candle, Quote, SymbolData } from '../../shared/types.ts';

// A "+" in a link is read as a space, and keys made by a host can hold one.
const fromLink = new URLSearchParams(location.hash.slice(1)).get('key')?.replaceAll(' ', '+');
if (fromLink) {
  localStorage.setItem('accessKey', fromLink);
  history.replaceState(null, '', location.pathname);
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const key = localStorage.getItem('accessKey');
  if (key) headers.set('x-access-key', key);
  const res = await fetch(path, { ...init, headers }).catch(() => {
    throw new Error('The Sangam server is not answering. Is it still running?');
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? `Request failed (${res.status}).`), { status: res.status });
  return body as T;
}

export interface Config { provider: SymbolData['source']; ai: 'gemini' | 'ollama' | 'anthropic' | 'claude-cli'; aiReady: boolean; brokers: { upstox: boolean; fyers: boolean }; alpaca: boolean }
export const getConfig = () => call<Config>('/api/config');

export const findSymbols = (text: string) => call<{ symbol: string; name: string }[]>(`/api/search?q=${encodeURIComponent(text)}`);

export const getCandles = (symbol: string, source: string) =>
  call<SymbolData>(`/api/candles?symbol=${encodeURIComponent(symbol)}&source=${source}`);

export const getLatest = (symbol: string, source: string) =>
  call<{ bars: Candle[]; quoteTime?: number; price?: number }>(`/api/latest?symbol=${encodeURIComponent(symbol)}&source=${source}`);

export const askCoach = (body: object) =>
  call<CoachReport>('/api/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const getQuotes = (symbols: readonly string[]) =>
  call<Record<string, Quote>>(`/api/quotes?symbols=${encodeURIComponent(symbols.join(','))}`);
