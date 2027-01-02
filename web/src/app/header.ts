// The top bar and its menus: search, price source, exit plan, indicators, and the access key.
import { DEFAULT_SYMBOLS } from '../../../shared/markets.ts';
import type { MarketId } from '../../../shared/types.ts';
import { getConfig } from '../data/api.ts';
import { INDICATORS, type ChartStyle } from '../chart/price-chart.ts';
import { drawCharts, layerSwitch, stopReplay } from '../chart/chart-area.ts';
import { $, h } from '../ui/dom.ts';
import { EXITS, EXIT_IDS } from '../../../shared/signal.ts';
import { suggestions } from '../ui/search.ts';
import { chosenExit, market, save, state, stored } from '../data/state.ts';
import { toast } from '../ui/toast.ts';
import { drawTradingView } from '../chart/tradingview.ts';
import { notice } from '../ui/notice.ts';
import { tradingView, ruleChanged } from './redraw.ts';
import { load, find } from './load-symbol.ts';

export function bindHeader() {
  for (const b of $('markets').querySelectorAll('button')) {
    b.addEventListener('click', () => {
      const chosen = b.dataset.market as MarketId;
      if (chosen !== market()) void load(state.watch[chosen][0] ?? DEFAULT_SYMBOLS[chosen][0]);
    });
  }

  const input = $<HTMLInputElement>('symbol');
  suggestions((symbol) => void find(symbol));
  $('search').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim().toUpperCase();
    input.blur();
    void find(text);
  });
  input.addEventListener('change', () => $<HTMLFormElement>('search').requestSubmit());
  input.addEventListener('focus', () => input.select());

  const source = $<HTMLSelectElement>('source');
  source.value = state.source;
  source.addEventListener('change', () => { state.source = source.value; save('source', state.source); void load(); });
  const exit = $<HTMLSelectElement>('exit');
  exit.append(...EXIT_IDS.map((id) => h('option', { value: id }, EXITS[id].name)));
  exit.value = chosenExit();
  exit.addEventListener('change', () => {
    save('exit', exit.value);
    ruleChanged();
    toast(`Exit plan: ${EXITS[chosenExit()].name}. Practice trades already running keep their old plan.`);
  });
  $('refresh').addEventListener('click', () => void load());

  let install: (Event & { prompt: () => void }) | null = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); install = e as typeof install; });
  $('install').addEventListener('click', () => {
    if (!install) return toast('Open your browser menu and choose "Install app" or "Add to Home screen".');
    install.prompt();
    install = null;
  });

  // Menus close with Escape, and when you click anywhere else.
  document.addEventListener('keydown', (e) => {
    const menu = e.key === 'Escape' && document.querySelector<HTMLDetailsElement>('details.menu[open]');
    if (!menu) return;
    menu.open = false;
    menu.querySelector('summary')!.focus();
  });
  document.addEventListener('click', (e) => {
    for (const menu of document.querySelectorAll<HTMLDetailsElement>('details.menu[open]')) if (!menu.contains(e.target as Node)) menu.open = false;
  });
}

/** The "Indicators" menu. */
export function bindIndicators() {
  const boxFor = ([key, , label, help, color]: (typeof INDICATORS)[number]) => {
    const box = h('input', { type: 'checkbox', checked: state.toggles.has(key) });
    box.addEventListener('change', () => {
      if (box.checked) state.toggles.add(key);
      else state.toggles.delete(key);
      save('toggles', [...state.toggles]);
      drawCharts();
    });
    return h('label', { title: help }, box, color && h('span', { class: 'swatch', style: `background:var(${color})` }), h('span', {}, label, h('small', { class: 'muted' }, help)));
  };
  const group = (name: string, where: string) => [h('h4', {}, name), ...INDICATORS.filter((i) => i[1] === where).map(boxFor)];
  $('toggles').append(...group('On the price', 'price'), ...group('In a strip below', 'below'));

  $('toggles').prepend(layerSwitch('smc', 'SMC zones and breaks'), layerSwitch('turns', 'Reversals (where price turned)'), layerSwitch('trades', 'Past trades (entry and exit)'));

  const style = $<HTMLSelectElement>('style');
  style.value = state.style;
  style.addEventListener('change', () => { state.style = style.value as ChartStyle; save('style', state.style); drawCharts(); });
  $('tvmode').addEventListener('click', () => { tradingView.on = !tradingView.on; stopReplay(); drawTradingView(tradingView.on, state.symbol); });
}

/** Turns off price sources this PC has no keys for. */
export function offerSources(config: Awaited<ReturnType<typeof getConfig>>) {
  const source = $<HTMLSelectElement>('source');
  const unavailable = (id: string, label: string) => {
    const option = source.querySelector<HTMLOptionElement>(`[value=${id}]`)!;
    option.disabled = true;
    option.textContent = label;
    if (state.source === id) state.source = 'yahoo';
  };
  // An older visit may have saved the made-up demo source, which is no longer offered.
  if (state.source === 'demo') state.source = '';
  state.source ||= config.provider;
  if (!config.alpaca) unavailable('alpaca', 'Alpaca (add keys)');
  if (!config.brokers.upstox) unavailable('upstox', 'Upstox (add token)');
  if (!config.brokers.fyers) unavailable('fyers', 'Fyers (add token)');
  source.value = state.source;
}

/** Lets a phone that lost its link, or an installed app with its own storage, enter the key. */
export function askForKey(reason: string) {
  const input = h('input', { type: 'password', 'aria-label': 'Access key', placeholder: 'Access key' });
  const use = () => {
    if (!input.value.trim()) return;
    localStorage.setItem('accessKey', input.value.trim());
    location.reload();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') use(); });
  notice(`${reason} This copy is private: ask the person who runs it for the key. On your own PC it is after "#key=" in the printed link. `, input, h('button', { type: 'button', onclick: use }, 'Use key'));
}

/** Shown once, so a new user knows where the instructions are. */
export function welcome() {
  if (stored('welcomed', false)) return;
  save('welcomed', true);
  toast('Welcome! New here? Open Learn for a 2-minute guide.');
}
