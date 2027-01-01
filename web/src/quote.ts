import { MARKETS } from '../../shared/markets.ts';
import type { SymbolData } from '../../shared/types.ts';
import { $, h } from './dom.ts';
import { analyzeDayChange, price, signed, tone } from './panels.ts';

/** Where the price came from and how old its newest candle is, in this device's time. */
function origin(d: SymbolData) {
  const from = d.name.endsWith('(Binance)') ? 'Binance, live' : d.name.endsWith('(via Yahoo)') || d.source === 'yahoo' ? 'Yahoo, may be delayed' : d.source === 'alpaca' ? 'Alpaca IEX' : d.source === 'upstox' ? 'Upstox' : d.source === 'fyers' ? 'Fyers' : 'Made-up demo data';
  const at = d.quoteTime ?? d.five.at(-1)?.time;
  return `${from}${at ? ` · ${new Date(at * 1000).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : ''}`;
}

export function drawQuote(data: SymbolData | null) {
  if (!data) return $('quote').replaceChildren();
  const q = analyzeDayChange(data);
  $('quote').replaceChildren(
    h('small', {}, data.name),
    h('b', {}, `${MARKETS[data.market].currency}${price(q.last)}`),
    h('span', { class: tone(q.diff) }, `${signed(q.diff)} (${signed(q.pct, '%')})`),
    h('span', { class: 'origin' }, origin(data)),
  );
}
