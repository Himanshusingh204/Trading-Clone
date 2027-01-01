// Numbers and times, written the same way on every page.
import { MARKETS, money } from '../../../shared/markets.ts';
import { formatWhen } from '../../../shared/time.ts';
import type { MarketId } from '../../../shared/types.ts';
import { zoneFor } from './clock.ts';

export const price = (v: number) => (Number.isFinite(v) ? money(v) : 'n/a');
export const signed = (v: number, unit = '') => `${v > 0 ? '+' : ''}${v.toFixed(2)}${unit}`;
export const tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : 'muted');
export const currencyOf = (market: MarketId) => MARKETS[market].currency;
/** A past moment in the chosen clock: "Today 15:41", "Mon 28 Dec 2026, 13:00". */
export const when = (time: number, market: MarketId) => formatWhen(time, zoneFor(market), Date.now() / 1000);
/** 1234567 as "1.23M". */
export const compact = (v: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(v);
