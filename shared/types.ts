export interface Candle {
  /** Bar open time, UNIX seconds (UTC). */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Last price and its change in percent: since the previous close, or over 24 hours for coins. */
export interface Quote { last: number; pct: number }

export type MarketId = 'IN' | 'US' | 'GL';
export type Side = 'long' | 'short';

/** The only two series fetched from a provider; every timeframe is built from them. */
export interface Feed {
  five: Candle[];
  hour: Candle[];
}

export interface SymbolData extends Feed {
  symbol: string;
  name: string;
  market: MarketId;
  source: 'yahoo' | 'alpaca' | 'demo' | 'upstox' | 'fyers';
  /** When the server fetched it, UNIX seconds. */
  asOf: number;
  /** Time of the provider's latest quote; delayed feeds lag the clock. */
  quoteTime?: number;
  /** The provider's own price and change. After the close this is the official closing price, which no candle holds. */
  quote?: Quote;
}
