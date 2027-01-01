// The price at the top of the chart, where it came from, and the day's key figures.
import { freshness } from '../../../shared/freshness.ts';
import { dayMove, keyStats } from '../../../shared/stats.ts';
import type { SymbolData } from '../../../shared/types.ts';
import { $, h } from './dom.ts';
import { compact, currencyOf, price, signed, tone, when } from './format.ts';
import { zoneName } from './clock.ts';

/** A new live price against the same earlier price. */
export function moveQuote(d: SymbolData, last: number | undefined) {
  if (!d.quote || !last) return;
  const before = d.quote.last / (1 + d.quote.pct / 100);
  d.quote = { last, pct: (last / before - 1) * 100 };
}

/** Where the price came from and the time of it, in the chosen clock. */
function origin(d: SymbolData) {
  const from = d.name.endsWith('(Binance)') ? 'Binance, live' : d.name.endsWith('(via Yahoo)') || d.source === 'yahoo' ? 'Yahoo, may be delayed' : d.source === 'alpaca' ? 'Alpaca IEX' : d.source === 'upstox' ? 'Upstox' : d.source === 'fyers' ? 'Fyers' : 'Made-up demo data';
  const at = d.quoteTime ?? d.five.at(-1)?.time;
  const closing = d.quote && d.market === 'IN' && freshness(d.five, d.market, Math.floor(Date.now() / 1000)) === 'closed' ? ', closing price' : '';
  return `${from}${closing}${at ? `, last price: ${when(at, d.market)} ${zoneName(d.market)}` : ''}`;
}

/** Each figure with its meaning, shown when the pointer rests on it. */
function drawStats(d: SymbolData) {
  const s = keyStats(d);
  if (!s) return $('stats').replaceChildren();
  const cell = (label: string, value: string, help: string) => h('div', { title: help }, h('dt', {}, label), h('dd', {}, value));
  $('stats').replaceChildren(
    cell('Open', price(s.open), 'First price of the latest session'),
    cell('High', price(s.high), 'Highest price of the latest session'),
    cell('Low', price(s.low), 'Lowest price of the latest session'),
    cell('Prev close', price(s.prevClose), 'Last price of the session before'),
    cell('Volume', s.volume ? compact(s.volume) : 'none', 'How many were traded in the latest session. An index has none.'),
    cell('52w high', price(s.yearHigh), 'Highest price in the last 52 weeks of data'),
    cell('52w low', price(s.yearLow), 'Lowest price in the last 52 weeks of data'),
  );
}

let shown: { symbol: string; last: number } | null = null;

export function drawQuote(data: SymbolData | null) {
  if (!data) {
    $('stats').replaceChildren();
    return $('quote').replaceChildren();
  }
  const q = dayMove(data);
  const moved = shown?.symbol === data.symbol && q.last !== shown.last ? (q.last > shown.last ? 'rose' : 'fell') : undefined;
  shown = { symbol: data.symbol, last: q.last };
  $('quote').replaceChildren(
    h('small', {}, data.name),
    h('b', { class: moved }, `${currencyOf(data.market)}${price(q.last)}`),
    h('span', { class: tone(q.diff) }, `${signed(q.diff)} (${signed(q.pct, '%')}) ${data.name.endsWith('(Binance)') ? 'in 24 hours' : 'since the last close'}`),
    h('span', { class: 'origin' }, origin(data)),
  );
  drawStats(data);
}
