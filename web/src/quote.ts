import { freshness } from '../../shared/freshness.ts';
import { MARKETS } from '../../shared/markets.ts';
import type { SymbolData } from '../../shared/types.ts';
import { $, h } from './dom.ts';
import { analyzeDayChange, price, signed, tone, when } from './panels.ts';

/** A new live price against the same earlier price. */
export function moveQuote(d: SymbolData, last: number | undefined) {
  if (!d.quote || !last) return;
  const before = d.quote.last / (1 + d.quote.pct / 100);
  d.quote = { last, pct: (last / before - 1) * 100 };
}

/** Where the price came from and how old its newest candle is, in this device's time. */
function origin(d: SymbolData) {
  const from = d.name.endsWith('(Binance)') ? 'Binance, live' : d.name.endsWith('(via Yahoo)') || d.source === 'yahoo' ? 'Yahoo, may be delayed' : d.source === 'alpaca' ? 'Alpaca IEX' : d.source === 'upstox' ? 'Upstox' : d.source === 'fyers' ? 'Fyers' : 'Made-up demo data';
  const at = d.quoteTime ?? d.five.at(-1)?.time;
  const closing = d.quote && d.market === 'IN' && freshness(d.five, d.market, Math.floor(Date.now() / 1000)) === 'closed' ? ', closing price' : '';
  return `${from}${closing}${at ? `, ${when(at, d.market)}` : ''}`;
}

let shown: { symbol: string; last: number } | null = null;

export function drawQuote(data: SymbolData | null) {
  if (!data) return $('quote').replaceChildren();
  const q = analyzeDayChange(data);
  const moved = shown?.symbol === data.symbol && q.last !== shown.last ? (q.last > shown.last ? 'rose' : 'fell') : undefined;
  shown = { symbol: data.symbol, last: q.last };
  $('quote').replaceChildren(
    h('small', {}, data.name),
    h('b', { class: moved }, `${MARKETS[data.market].currency}${price(q.last)}`),
    h('span', { class: tone(q.diff) }, `${signed(q.diff)} (${signed(q.pct, '%')}) ${data.name.endsWith('(Binance)') ? 'in 24 hours' : 'since the last close'}`),
    h('span', { class: 'origin' }, origin(data)),
  );
}
