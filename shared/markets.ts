import type { MarketId } from './types.ts';

export const MARKETS = {
  IN: { label: 'India (NSE)', timezone: 'Asia/Kolkata', open: 9 * 60 + 15, close: 15 * 60 + 30, currency: '₹' },
  US: { label: 'United States', timezone: 'America/New_York', open: 9 * 60 + 30, close: 16 * 60, currency: '$' },
  // Crypto never closes; metal and oil futures pause on weekends, which shows up as old data.
  GL: { label: 'Crypto & Gold', timezone: 'UTC', open: 0, close: 24 * 60, currency: '$' },
} as const;

export const TIMEFRAMES = [240, 60, 30, 15, 10, 5] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

export const tfLabel = (tf: number): string => (tf >= 60 ? `${tf / 60}h` : `${tf}m`);

export const DEFAULT_SYMBOLS: Record<MarketId, string[]> = {
  IN: ['^NSEI', '^NSEBANK', 'RELIANCE.NS', 'TCS.NS', 'HDFCBANK.NS', 'INFY.NS'],
  US: ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'TSLA'],
  GL: ['BTC-USD', 'ETH-USD', 'SOL-USD', 'GC=F', 'SI=F', 'CL=F'],
};

/** Smallest amount that can be bought: coins split, shares do not. */
export const lotStep = (market: MarketId) => (market === 'GL' ? 0.0001 : 1);

export const marketOf = (symbol: string): MarketId =>
  /-USD$|=F$/i.test(symbol) ? 'GL' : /\.(NS|BO)$/i.test(symbol) || /^\^(NSE|BSE|CNX)/i.test(symbol) ? 'IN' : 'US';

const formatters = new Map<string, Intl.DateTimeFormat>();
const offsets = new Map<string, number>();

/** Seconds to add to UTC to get exchange wall-clock time (handles US daylight saving). */
export function tzOffset(time: number, market: MarketId): number {
  const zone = MARKETS[market].timezone;
  const key = `${zone}:${Math.floor(time / 3600)}`;
  let offset = offsets.get(key);
  if (offset === undefined) {
    let f = formatters.get(zone);
    if (!f) {
      f = new Intl.DateTimeFormat('en-US', {
        timeZone: zone, hourCycle: 'h23',
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
      });
      formatters.set(zone, f);
    }
    const p: Record<string, number> = {};
    for (const part of f.formatToParts(time * 1000)) p[part.type] = Number(part.value);
    offset = Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - time) / 60) * 60;
    offsets.set(key, offset);
  }
  return offset;
}

/** Local day number and minute of day at the exchange. */
export function localClock(time: number, market: MarketId): { day: number; minute: number } {
  const local = time + tzOffset(time, market);
  return { day: Math.floor(local / 86400), minute: Math.floor((local % 86400) / 60) };
}

/** Small prices, such as some coins, need more decimals: 0.15 would hide the whole move. */
export const decimals = (price: number): number => (Math.abs(price) < 1 ? 5 : Math.abs(price) < 10 ? 4 : 2);
export const money = (v: number): string => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: decimals(v) });
