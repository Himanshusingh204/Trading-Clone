import { tradingViewUrl, tradingViewWidgetUrl } from '../../../shared/links.ts';
import { $, h } from '../ui/dom.ts';

/** Their chart sits in a frame: our signals cannot read it, and it does not change them. */
export function drawTradingView(on: boolean, symbol: string) {
  document.querySelector('.stage')!.classList.toggle('tv-on', on);
  $('tv').hidden = !on;
  $('tvmode').setAttribute('aria-pressed', String(on));
  if (!on) return $('tv').replaceChildren();
  const url = tradingViewWidgetUrl(symbol, document.documentElement.dataset.theme ?? 'light');
  // Reloading the frame would wipe the user's drawings, so only when the chart really changes.
  if ($('tv').dataset.url === url && $('tv').firstChild) return;
  $('tv').dataset.url = url ?? '';
  const link = h('a', { href: tradingViewUrl(symbol), target: '_blank', rel: 'noreferrer' }, 'Open the full chart on TradingView');
  $('tv').replaceChildren(
    h('button', { type: 'button', class: 'back', onclick: () => $('tvmode').click() }, 'Back to the Sangam chart'),
    ...(url
      ? [h('iframe', { src: url, title: `TradingView chart for ${symbol}`, allow: 'fullscreen' }), h('p', { class: 'muted' }, symbol.endsWith('.NS') ? 'Daily chart of the BSE listing: TradingView gives no NSE or intraday data in this widget. ' : '', link)]
      : [h('p', { class: 'notice' }, 'TradingView does not allow NIFTY indices in its free widget. Pick a stock, or open it on their site.'), link]),
  );
}
