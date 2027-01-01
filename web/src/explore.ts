/** The Markets page: our own price tables plus TradingView's official free widgets. */
import { LISTS } from '../../shared/universe.ts';
import { shortName } from '../../shared/symbols.ts';
import { getQuotes } from './api.ts';
import { $, h } from './dom.ts';
import { price, signed, tone } from './panels.ts';

type Quote = { last: number; pct: number };

const WORLD: Record<string, string> = {
  '^NSEI': 'NIFTY 50', '^BSESN': 'SENSEX', '^NSEBANK': 'BANK NIFTY', '^GSPC': 'S&P 500', '^IXIC': 'NASDAQ', '^DJI': 'DOW JONES',
  '^FTSE': 'FTSE 100', '^N225': 'NIKKEI 225', '^HSI': 'HANG SENG', 'INR=X': 'USD / INR', 'EURUSD=X': 'EUR / USD', 'GBPINR=X': 'GBP / INR',
};
/** Foreign indices and currencies trade other hours than this app's charts understand. */
const NO_CHART = new Set(['^FTSE', '^N225', '^HSI', 'INR=X', 'EURUSD=X', 'GBPINR=X']);

const TABS = { overview: 'Overview', heatmap: 'Heatmap', screener: 'Screener', calendar: 'Calendar', news: 'News', company: 'Company' } as const;
type Tab = keyof typeof TABS;

const WIDGETS: Record<Exclude<Tab, 'overview'>, { name: string; note: string; settings: (symbol: string) => object }> = {
  heatmap: { name: 'stock-heatmap', note: 'Bigger box: bigger company. Green rose today, red fell.', settings: () => ({ dataSource: 'SENSEX', exchanges: [], grouping: 'sector', blockSize: 'market_cap_basic', blockColor: 'change', hasTopBar: true, isZoomEnabled: true }) },
  screener: { name: 'screener', note: 'Filter and sort stocks.', settings: () => ({ market: 'india', defaultColumn: 'overview', defaultScreen: 'most_capitalized', showToolbar: true }) },
  calendar: { name: 'events', note: 'Data releases that can move prices sharply. Be careful trading around them.', settings: () => ({ countryFilter: 'in,us', importanceFilter: '0,1' }) },
  news: { name: 'timeline', note: 'Market headlines.', settings: () => ({ feedMode: 'all_symbols', displayMode: 'regular' }) },
  company: { name: 'financials', note: 'Company results for the symbol open on the chart.', settings: (symbol) => ({ symbol, displayMode: 'regular' }) },
};

let tab: Tab = 'overview';
/** Fetches the price boards again while they are on screen. */
export let refreshMarkets = () => {};

function widget(id: Exclude<Tab, 'overview'>, symbol: string) {
  const { name, note, settings } = WIDGETS[id];
  // Indices, coins and commodities have no company results.
  if (id === 'company' && !/^(NSE:|BSE:)?[A-Z][A-Z0-9_.]*$/.test(symbol.replace(/^(NSE:(BANK)?NIFTY|BSE:SENSEX)$/, ''))) {
    return [h('p', { class: 'notice' }, 'Open a company share on the chart first (for example RELIANCE or AAPL), then come back here.')];
  }
  const theme = document.documentElement.dataset.theme ?? 'light';
  const json = { width: '100%', height: '100%', colorTheme: theme, isTransparent: false, locale: 'in', ...settings(symbol) };
  return [
    h('p', { class: 'muted' }, `${note} Shown by TradingView.`),
    h('iframe', { class: 'widget', title: `${TABS[id]} from TradingView`, src: `https://www.tradingview-widget.com/embed-widget/${name}/?locale=in#${encodeURIComponent(JSON.stringify(json))}` }),
  ];
}

function table(title: string, rows: [string, Quote][], open: (symbol: string) => void) {
  return h('section', { class: 'board' },
    h('h3', {}, title),
    rows.length
      ? h('ul', {}, rows.map(([symbol, q]) => h('li', {},
          h(NO_CHART.has(symbol) ? 'div' : 'button', { class: 'board-row', ...(NO_CHART.has(symbol) ? {} : { type: 'button', onclick: () => open(symbol) }) },
            h('b', {}, WORLD[symbol] ?? shortName(symbol)), h('span', {}, price(q.last)), h('span', { class: tone(q.pct) }, signed(q.pct, '%'))))))
      : h('p', { class: 'muted' }, 'No prices right now. Try again shortly.'));
}

async function overview(host: HTMLElement, open: (symbol: string) => void) {
  if (!host.childElementCount) host.replaceChildren(h('p', { class: 'muted' }, 'Loading prices…'));
  const pick = async (symbols: readonly string[]) => {
    const quotes: Record<string, Quote> = await getQuotes(symbols).catch(() => ({}));
    return symbols.flatMap((s): [string, Quote][] => (quotes[s] ? [[s, quotes[s]]] : []));
  };
  const [world, nifty, coins, metals] = await Promise.all([
    pick(Object.keys(WORLD)), pick(LISTS.IN['NIFTY 50']), pick(LISTS.GL.Crypto), pick(LISTS.GL['Gold, metals, energy']),
  ]);
  const ranked = [...nifty].sort((a, b) => b[1].pct - a[1].pct);
  host.replaceChildren(
    table('Indices', world.filter(([s]) => s.startsWith('^')), open),
    table('NIFTY 50: top gainers', ranked.filter(([, q]) => q.pct > 0).slice(0, 8), open),
    table('NIFTY 50: top losers', ranked.filter(([, q]) => q.pct < 0).reverse().slice(0, 8), open),
    table('Crypto', coins.slice(0, 8), open),
    table('Gold, metals, energy', metals, open),
    table('Currencies', world.filter(([s]) => s.endsWith('=X')), open),
  );
}

/** `symbol` is TradingView's name for whatever is open on the chart. */
export function renderMarkets(symbol: () => string, open: (symbol: string) => void) {
  const body = h('div', {});
  const show = () => {
    body.replaceChildren();
    body.className = tab === 'overview' ? 'boards' : 'widget-host';
    if (tab === 'overview') void overview(body, open);
    else body.replaceChildren(...widget(tab, symbol()));
  };
  const tabs = h('div', { class: 'subnav', role: 'group', 'aria-label': 'Markets sections' }, (Object.keys(TABS) as Tab[]).map((id) =>
    h('button', { type: 'button', 'aria-pressed': String(id === tab), onclick: (e: Event) => {
      tab = id;
      for (const b of tabs.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === e.currentTarget));
      show();
    } }, TABS[id])));
  $('explore').replaceChildren(
    h('h1', {}, 'Markets'),
    tabs,
    h('h2', { class: 'sr-only' }, 'Prices and tools'),
    body,
    h('div', { class: 'site-foot' },
      h('div', {}, h('h4', {}, 'Sangam'), h('p', {}, 'A study tool. It places no orders and is not investment advice.')),
      h('div', {}, h('h4', {}, 'Data'), h('p', {}, 'Yahoo (delayed), Binance (coins), your broker. Widgets and charts by TradingView.')),
      h('div', {}, h('h4', {}, 'Stay safe'), h('p', {}, 'Practise first. Never trade with borrowed money. No signal is guaranteed.')),
    ),
  );
  show();
  refreshMarkets = () => { if (tab === 'overview' && body.isConnected) void overview(body, open); };
}
