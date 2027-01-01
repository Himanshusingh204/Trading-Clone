// Starting point: switches pages, loads a symbol and connects the header.
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/anek-latin/400.css';
import '@fontsource/anek-latin/500.css';
import '@fontsource/anek-latin/600.css';
import './styles.css';
import {
  AlignJustify, ArrowRight, ArrowUpRight, CircleDashed, Equal, Eraser, ListPlus, MoveDiagonal, MoveUpRight, Bell, BookOpen, Camera, ChartCandlestick, Crosshair, Ellipsis, Eye, Globe, History, Layers, LayoutGrid, List,
  Magnet, Maximize, Minus, NotebookPen, PanelLeft, PanelRight, PencilRuler, Play, Redo2, RefreshCw, Rewind, Ruler, Search, SeparatorVertical,
  RotateCcw, Settings, SkipForward, SlidersHorizontal, Sparkles, SquareDashed, Target, Trash2, TrendingUp, Type, Undo2, X,
  createIcons,
} from 'lucide';
import { DEFAULT_SYMBOLS, MARKETS, tfLabel } from '../../shared/markets.ts';
import type { MarketId } from '../../shared/types.ts';
import { DAY } from '../../shared/chartdata.ts';
import { scenarios } from '../../shared/planner.ts';
import { tradingViewUrl } from '../../shared/links.ts';
import { candidates, shortName } from '../../shared/symbols.ts';
import type { Plan } from '../../shared/strategy.ts';
import { createAlerts } from './data/alerts.ts';
import { bindCallBar } from './panels/signal-strip.ts';
import { findSymbols, getCandles, recentCandles, getConfig } from './data/api.ts';
import { INDICATORS, type ChartStyle } from './chart/price-chart.ts';
import { bindChartControls, clearCharts, drawCharts, dropTrade, layerSwitch, locate, stopReplay, tickCharts } from './chart/chart-area.ts';
import { asOfTime } from '../../shared/freshness.ts';
import { summary } from '../../shared/summary.ts';
import { drawMarketStatus, startMarketStatus } from './ui/market-status.ts';
import { setupCoach } from './panels/ai-help.ts';
import { bindClock } from './ui/clock.ts';
import { bindDisplay } from './ui/display.ts';
import { bindActivity, note, showMood } from './ui/activity.ts';
import { $, h } from './ui/dom.ts';
import { bindDrawingTools, forgetUndone } from './chart/drawing-tools.ts';
import { renderMarkets } from './pages/markets.ts';
import { startLive } from './data/live-prices.ts';
import { addPaperTrade, renderJournal, watchTrades } from './pages/practice.ts';
import { VERDICT, read, renderPlan } from './panels/signal.ts';
import { price, when } from './ui/format.ts';
import { refreshWatchCalls, renderWatchlist } from './panels/stock-list.ts';
import { openPastTest, renderBacktest } from './pages/past-test.ts';
import { renderPlanner } from './panels/planner.ts';
import { drawQuote } from './ui/quote.ts';
import { renderSmc, updateSmc } from './panels/smc.ts';
import { RULES } from '../../shared/smc.ts';
import { EXITS, EXIT_IDS } from '../../shared/signal.ts';
import { suggestions } from './ui/search.ts';
import { chosenExit, chosenRule, costFor, current, market, press, save, state, stored } from './data/state.ts';
import { stream } from './data/coin-stream.ts';
import { notify, toast } from './ui/toast.ts';
import { closeTrade, tradeEvents } from './panels/trade-list.ts';
import { drawTradingView } from './chart/tradingview.ts';

const alerts = createAlerts(() => state.source, notice);
let coach: ReturnType<typeof setupCoach>;
let syncCallBar = () => '';
let syncClock = () => {};
/** Gives the open Planner the newest reading. */
let plannerLive: ReturnType<typeof renderPlanner> | undefined;
let tradingViewOn = false;
/** Only the answer to the newest load is used. */
let request = 0;
let lastCall: string | null = null;

function said(message: string) {
  toast(message);
  return message;
}

function notice(message: string, ...actions: HTMLElement[]) {
  $('notice').replaceChildren(message, ...actions);
  $('notice').hidden = !message;
}

// ---- Pages and views ----

/** Views that fill the window. All others are parts of the chart page. */
const PAGES: Record<string, string> = { markets: 'explore', test: 'test-page', journal: 'journal-page', guide: 'guide' };
/** What the address shows, so the Back button works and a page can be bookmarked. */
const ROUTES: Record<string, string> = { chart: 'chart', watch: 'stocks', plan: 'signal', smc: 'smc', planner: 'planner', coach: 'ai', markets: 'markets', test: 'past-test', journal: 'practice', guide: 'learn', results: 'chart-past-test' };
/** One line under the side tabs: what the tab is for and what to do there. */
const TIPS: Record<string, string> = {
  plan: 'Read the answer, then the five checks. Wait means do nothing.',
  smc: 'Pick an entry rule. The map shows zones on 4h, 1h and 15m.',
  planner: 'Type entry, stop and target to see the quantity and what you could lose.',
  results: 'What this rule did on old prices. Press a trade to see it on the chart.',
  coach: 'Ask for a second opinion. Check every price it gives.',
};
const TITLES: Record<string, string> = { markets: 'Markets', test: 'Past test', journal: 'Practice', guide: 'Learn' };
const SIDE = ['plan', 'smc', 'planner', 'results', 'coach'];

const openView = () => document.body.dataset.view ?? 'chart';
/** The side tab last read, so coming back to the chart finds it open again. */
let sideTab = 'plan';

/** Slides the marker of a bar to the chosen item. The first time it is simply put there. */
function glide(bar: HTMLElement, item: HTMLElement | null | undefined) {
  if (!item?.offsetWidth) return;
  bar.style.setProperty('--x', `${item.offsetLeft}px`);
  bar.style.setProperty('--w', `${item.offsetWidth}px`);
  if (!bar.hasAttribute('data-ready')) requestAnimationFrame(() => bar.setAttribute('data-ready', ''));
}

const markBars = () => {
  const one = (bar: string, item: string) => glide(document.querySelector<HTMLElement>(bar)!, document.querySelector<HTMLElement>(`${bar} ${item}`));
  one('.nav', '[aria-current]');
  one('.tabs', '[aria-selected=true]');
  one('.dock', '> :is([aria-current], [data-here])');
};

/** Pages run under the glass bars, so they must know how tall the bars are. Text size and screen size change that. */
function watchBars() {
  const measure = () => {
    for (const [name, bar] of [['--bar', '.top'], ['--foot', '.dock']]) document.body.style.setProperty(name, `${document.querySelector<HTMLElement>(bar)!.offsetHeight}px`);
    markBars();
  };
  const watch = new ResizeObserver(measure);
  for (const bar of ['.top', '.dock', '.nav', '.tabs']) watch.observe(document.querySelector(bar)!);
  measure();
}

/** The order of the buttons, so a page can come in from the side its button is on. */
const ORDER = ['watch', 'chart', ...SIDE, 'markets', 'test', 'journal', 'guide'];

/** Opens a page, a side tab, or on a phone one full screen. */
function setView(view: string, address: 'push' | 'replace' | 'keep' = 'push') {
  // A computer shows list, chart and side panel together, so "chart" means all three.
  if (!onPhone() && (view === 'chart' || view === 'watch')) view = sideTab;
  // A phone has no room beside the chart.
  if (onPhone() && view === 'results') view = 'test';
  if (SIDE.includes(view)) sideTab = view;
  const page = PAGES[view];
  const before = openView();
  document.body.style.setProperty('--from', String(Math.sign(ORDER.indexOf(view) - ORDER.indexOf(before))));
  document.body.dataset.view = view;
  document.querySelector('main')!.hidden = !!page;
  for (const [name, id] of Object.entries(PAGES)) $(id).hidden = name !== view;
  if (view !== 'markets') $('explore').replaceChildren();
  else if (before !== 'markets' || !$('explore').childElementCount) {
    renderMarkets(
      () => decodeURIComponent(tradingViewUrl(state.symbol).split('symbol=')[1]),
      (symbol) => { setView('chart'); void load(symbol); },
    );
  }

  const mark = (b: HTMLElement, on: boolean) => (on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  for (const b of document.querySelectorAll<HTMLElement>('.nav button')) mark(b, b.dataset.view === (page ? view : 'chart'));
  for (const b of document.querySelectorAll<HTMLElement>('.dock button')) mark(b, b.dataset.view === view);
  $('more').toggleAttribute('data-here', !!$('more').querySelector('[aria-current]'));
  const panel = SIDE.includes(view) ? view : sideTab;
  for (const b of document.querySelectorAll<HTMLElement>('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.view === panel));
  $('tip').textContent = TIPS[panel];
  markBars();
  document.title = TITLES[view] ? `${TITLES[view]}, Sangam` : 'Sangam: six timeframes, one decision';
  const route = `#/${ROUTES[!page && !onPhone() && view === 'plan' ? 'chart' : view]}`;
  if (address !== 'keep' && location.hash !== route) history[address === 'push' ? 'pushState' : 'replaceState'](null, '', route);

  // A chart drawn while hidden had no width to fit itself to.
  const seen = (v: string) => !PAGES[v] && (!onPhone() || v === 'chart');
  if (seen(view) && !seen(before)) setTimeout(() => { if (document.querySelector('#charts .locate[aria-pressed=true]')) locate(); }, 60);
  if (view === 'watch') drawWatchlist();
  if (view === 'journal') void renderJournal();
  if (view === 'test' || view === 'results') {
    // One Past test for both places, so filters and ticks are kept when it moves.
    if (view === 'results') $('results').append($('test'));
    else document.querySelector('#test-page .page-foot')!.before($('test'));
    openPastTest();
  }
}

/** Shows what the address asks for: at the start, and after Back or Forward. */
function followAddress(address: 'replace' | 'keep' = 'keep') {
  const name = location.hash.replace(/^#\/?/, '');
  setView(Object.keys(ROUTES).find((view) => ROUTES[view] === name) ?? 'chart', address);
}

/** The stock list and the signal panel can be put away to give the chart the whole width. */
function bindPanes() {
  const away = new Set(stored<string[]>('away', innerWidth < 1200 ? ['list'] : []));
  const apply = () => {
    for (const name of ['list', 'side']) {
      document.body.toggleAttribute(`data-no-${name}`, away.has(name));
      $(`pane-${name}`).setAttribute('aria-pressed', String(!away.has(name)));
    }
  };
  const turn = (name: string) => {
    if (!away.delete(name)) away.add(name);
    save('away', [...away]);
    apply();
  };
  for (const name of ['list', 'side']) $(`pane-${name}`).addEventListener('click', () => turn(name));
  // Asking for a side tab brings the panel back.
  for (const b of document.querySelectorAll<HTMLElement>('[data-go]')) b.addEventListener('click', () => { if (SIDE.includes(b.dataset.go!) && away.has('side')) turn('side'); });
  apply();
}

/** Our own chart, not TradingView's, as only ours can show the app's levels and trades. */
function ownChart() {
  if (!tradingViewOn) return;
  tradingViewOn = false;
  drawTradingView(false, state.symbol);
}

function showPlan(plan: Plan) {
  ownChart();
  dropTrade();
  stopReplay();
  current.preview = plan;
  state.layout = 'single';
  setView('chart');
  drawCharts();
  locate();
}

function viewFrame(tf: number) {
  ownChart();
  stopReplay();
  state.tf = tf;
  state.layout = 'single';
  // On a computer the chart is already beside the tab being read.
  if (onPhone() || PAGES[openView()]) setView('chart');
  drawCharts();
  locate();
}

const onPhone = () => matchMedia('(max-width: 900px)').matches;

/** A trade opens on the chart; closing it returns to the list it came from. */
function bindTrades() {
  let from = '';
  tradeEvents.opened = () => {
    ownChart();
    const view = openView();
    if (!PAGES[view] && (!onPhone() || view === 'chart')) return;
    // On a computer the list stays in sight beside the chart.
    if (!onPhone()) {
      if ($('pane-side').getAttribute('aria-pressed') === 'false') $('pane-side').click();
      return setView('results');
    }
    from = view;
    setView('chart');
  };
  tradeEvents.closed = () => {
    if (from) setView(from);
    from = '';
  };
}

/** The Past test page for the open symbol. */
function drawPastTest() {
  if (!current.data) return;
  renderBacktest(current.data, { ruled: () => ruleChanged(), costed: () => ruleChanged(true), open: (symbol) => void load(symbol) });
}

// ---- What is drawn for the current symbol ----

function drawWatchlist() {
  const open = (symbol: string) => {
    // On a phone the list fills the screen, so show the chart that was asked for.
    if (document.body.dataset.view === 'watch') setView('chart');
    void load(symbol);
  };
  renderWatchlist(market(), state.source, state.watch[market()], open, (list) => {
    state.watch[market()] = list;
    save('watch', state.watch);
    drawWatchlist();
  }, state.symbol);
}

/** The timeframe buttons double as the agreement display. */
function drawSummary() {
  const { analysis } = current;
  for (const b of $('tfs').querySelectorAll('button')) {
    const tf = Number(b.dataset.tf);
    if (tf >= DAY) continue;
    const reading = analysis?.frames.find((f) => f.tf === tf)?.reading;
    const score = reading?.score ?? 0;
    const [mark, cls, word] = !reading ? ['', 'muted', 'no data'] : score >= 40 ? ['▲', 'up', 'up'] : score <= -40 ? ['▼', 'down', 'down'] : ['•', 'muted', 'unclear'];
    b.replaceChildren(tfLabel(tf), h('span', { class: cls, 'aria-hidden': 'true' }, mark));
    b.title = `${tfLabel(tf)}: ${word}`;
  }
}

function drawPlanner(marked?: Plan) {
  const { data, analysis, live } = current;
  if (!data || !analysis) return;
  plannerLive = renderPlanner({
    data, analysis, live, marked,
    show: showPlan,
    practice: async (plan, qty) => said(await addPaperTrade(data, plan, qty)),
    prompt: (mine, out) => void coach.prompt('check', mine, out),
  });
  alerts.draw();
}

function drawSignal(quiet: boolean, fresh: boolean) {
  const { data, analysis, live } = current;
  const panel = $('plan');
  // A background refresh must not steal focus from someone typing, or close opened details.
  if (!data || !analysis || (quiet && panel.contains(document.activeElement))) return;
  const opened = [...panel.querySelectorAll('details')].map((d) => d.open);
  renderPlan(data, analysis, live,
    async (qty) => said(await addPaperTrade(data, analysis.plan!, qty)),
    (out) => void coach.prompt('plan', '', out),
    (button, out) => void coach.plan(button, out),
    viewFrame);
  panel.querySelectorAll('details').forEach((d, i) => (d.open = !fresh && !!opened[i]));
}

/** Tells the user when a symbol they are watching turns into a setup. */
function announceSetup(quiet: boolean) {
  const { analysis, live } = current;
  const call = live === 'live' ? analysis?.side ?? null : null;
  if (quiet && call && call !== lastCall) {
    const message = `${shortName(state.symbol)}: ${VERDICT[call]} at ${price(analysis!.price)}. Check the past test before acting.`;
    toast(message);
    void notify('Sangam signal', message);
  }
  lastCall = call;
}

/** The SMC tab for the open symbol. */
function drawSmc() {
  if (!current.data) return;
  renderSmc({
    show: showPlan,
    view: viewFrame,
    practice: async (plan, qty) => said(await addPaperTrade(current.data!, plan, qty)),
    changed: () => ruleChanged(),
  });
}

/** One entry rule, exit plan and cost drive every page, so changing one redraws them all. */
function ruleChanged(keepTest = false) {
  syncCallBar();
  const { data } = current;
  if (!data) return;
  const { analysis, state: live } = read(data);
  Object.assign(current, { analysis, live, preview: null });
  lastCall = live === 'live' ? analysis.side : null;
  dropTrade();
  drawCharts();
  drawSignal(false, true);
  drawSmc();
  drawPlanner();
  if (!keepTest) drawPastTest();
  drawWatchlist();
}

/** Never leave one symbol's levels on screen under another symbol's name. */
function clearScreen(symbol: string) {
  current.data = current.analysis = current.preview = null;
  dropTrade();
  forgetUndone();
  stopReplay();
  clearCharts(`Loading ${symbol}…`);
  for (const panel of ['plan', 'smc', 'planner', 'test']) $(panel).replaceChildren();
  drawSummary();
  drawQuote(null);
}

/** Fetches a symbol and redraws. `quiet` is the once-a-minute background refresh. */
async function load(symbol = state.symbol, quiet = false) {
  const id = ++request;
  const switching = symbol !== current.data?.symbol || state.source !== current.data?.source;
  state.symbol = symbol;
  // A line from another market has different trading hours, so it does not carry over.
  if (current.compared && current.compared.market !== market()) {
    current.compared = null;
    $<HTMLInputElement>('versus').value = '';
  }
  drawTradingView(tradingViewOn, state.symbol);
  press($('markets'), 'market', market());
  syncClock();
  drawMarketStatus();
  $<HTMLInputElement>('symbol').value = symbol;
  if (!quiet) notice('');
  showMood('busy');
  if (switching) clearScreen(symbol);

  try {
    const kept = switching && !quiet ? recentCandles(symbol, state.source) : null;
    const data = kept ?? await getCandles(symbol, state.source);
    if (quiet && current.compared) current.compared = await getCandles(current.compared.symbol, state.source).catch(() => current.compared);
    if (id !== request) return;
    const fresh = !current.data;
    const { analysis, state: live } = read(data);
    Object.assign(current, { data, analysis, live });
    save('symbol', symbol);
    stream(() => current.data, () => current.replay !== null, (next) => { drawQuote(next); tickCharts(next); showMood(moodNow(), true); });
    announceSetup(quiet);
    reportLoad(data, quiet);
    // A background refresh must not remove the "did you mean" buttons.
    if (!(quiet && $('notice').querySelector('button'))) notice(data.source === 'demo' ? 'Demo data: these prices are made up.' : '');
    drawSummary();
    drawCharts();
    drawQuote(data);
    drawSignal(quiet, fresh);
    if (fresh) {
      drawPastTest();
      drawPlanner();
      drawSmc();
    } else {
      plannerLive?.(live, analysis);
      updateSmc();
    }
    // The list is always on screen on a desktop; redrawing on every refresh would make it flicker.
    if (switching || document.body.dataset.view === 'watch') drawWatchlist();
    if (openView() === 'journal') void renderJournal(true);
    // Shown at once from what the list had; now get the newest.
    if (kept) setTimeout(() => { if (id === request) void load(symbol, true); }, 400);
  } catch (error) {
    if (id !== request) return;
    showMood('old');
    note(`${shortName(symbol)}: ${(error as Error).message}`, 'down');
    if (current.data) return keepOldPrices((error as Error).message);
    $('charts').replaceChildren();
    notice((error as Error).message);
  }
}

const moodNow = () => (current.live === 'live' ? 'live' : current.live === 'closed' ? 'closed' : 'old');
let lastRead = '';

/** One line for each look at the market: the price, and the answer when it changes. */
function reportLoad(data: NonNullable<typeof current.data>, quiet: boolean) {
  const { analysis, live } = current;
  showMood(moodNow(), true);
  const name = shortName(data.symbol);
  note(`${quiet ? 'Checked' : 'Opened'} ${name} at ${price(data.five.at(-1)?.close ?? NaN)}`);
  const answer = live === 'live' ? (analysis!.side ? VERDICT[analysis!.side] : 'Wait') : 'Market not live';
  if (`${name} ${answer}` !== lastRead) note(`${name}: ${answer}. ${analysis!.reason}`, live === 'live' && analysis!.side ? (analysis!.side === 'long' ? 'up' : 'down') : '');
  lastRead = `${name} ${answer}`;
}

/** A failed refresh must say so, and old prices must not go on showing a Buy or Sell call as current. */
function keepOldPrices(reason: string) {
  const data = current.data!;
  const last = data.five.at(-1);
  current.live = read(data).state;
  drawSummary();
  drawCharts();
  drawSignal(true, false);
  plannerLive?.(current.live, current.analysis!);
  updateSmc();
  const upTo = last ? when(last.time, data.market) : 'earlier';
  notice(`Could not refresh (${reason}). Showing prices up to ${upTo}.`);
}

let finding = '';

/** Search without disturbing the chart on screen until something is really found. */
async function find(text: string) {
  if (!text || text === finding) return;
  // Past test can follow the search; the other pages have nothing to show for a symbol.
  if (PAGES[openView()] && openView() !== 'test') setView('chart');
  finding = text;
  try {
    notice('');
    let reason = '';
    for (const symbol of candidates(text, market())) {
      try {
        await getCandles(symbol, state.source);
        return await load(symbol);
      } catch (error) {
        reason = (error as Error).message;
        const { status } = error as { status?: number };
        if (status !== 404 && status !== 400) break;
      }
    }
    const matches = await findSymbols(text).catch(() => []);
    $<HTMLInputElement>('symbol').value = state.symbol;
    if (!matches.length) return notice(reason || `Nothing found for "${text}".`);
    notice(`"${text}" is not an exact symbol. Did you mean: `, ...matches.map((m) =>
      h('button', { type: 'button', title: m.symbol, onclick: () => { notice(''); void load(m.symbol); } }, `${m.name} (${m.symbol})`)));
  } finally {
    finding = '';
  }
}

// ---- Start-up ----

/** Everything that holds colours of its own is drawn again after a display setting changes. */
function redrawColours() {
  drawTradingView(tradingViewOn, state.symbol);
  drawCharts();
  if (openView() === 'markets') { $('explore').replaceChildren(); setView('markets', 'keep'); }
  drawPastTest();
}

/** Every time on screen follows the chosen clock. */
function redrawTimes() {
  drawCharts();
  if (!current.data) return;
  drawQuote(current.data);
  drawPastTest();
  drawSmc();
  drawSignal(false, false);
  drawPlanner();
  if (document.body.dataset.view === 'journal') void renderJournal();
  // The bar of an opened trade holds times too, so it closes rather than show old ones.
  closeTrade();
}

function bindHeader() {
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

function bindPages() {
  for (const b of document.querySelectorAll<HTMLElement>('.nav button, .tabs button, .dock button, [data-go]')) {
    b.addEventListener('click', () => setView(b.dataset.view ?? b.dataset.go!));
  }
  // One choice is all these menus are for, so they close after it.
  for (const menu of [$<HTMLDetailsElement>('more'), $<HTMLDetailsElement>('viewmenu')]) {
    for (const b of menu.querySelectorAll('button')) b.addEventListener('click', () => (menu.open = false));
  }
  addEventListener('popstate', () => followAddress());
  // Turning a phone or resizing the window can swap the layout under an open view.
  matchMedia('(max-width: 900px)').addEventListener('change', () => setView(onPhone() && location.hash === '#/chart' ? 'chart' : openView(), 'replace'));
  // Arrow keys move along the tabs, as screen readers announce.
  const tabs = [...document.querySelectorAll<HTMLElement>('.tabs button')];
  for (const [i, tab] of tabs.entries()) {
    tab.addEventListener('keydown', (e) => {
      const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!by) return;
      const next = tabs[(i + by + tabs.length) % tabs.length];
      next.focus();
      next.click();
    });
  }
  // The guide's table of contents scrolls instead of changing the address, which may hold the access key.
  for (const b of document.querySelectorAll<HTMLElement>('[data-scroll]')) {
    b.addEventListener('click', () => $(b.dataset.scroll!).scrollIntoView());
  }
}

/** The "Indicators" menu. */
function bindIndicators() {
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
  $('tvmode').addEventListener('click', () => { tradingViewOn = !tradingViewOn; stopReplay(); drawTradingView(tradingViewOn, state.symbol); });
}

/** Everything the AI is told about the chart on screen. */
function chartSummary() {
  const { data, analysis, live } = current;
  if (!data || !analysis) return '';
  return summary(data, analysis, { rule: chosenRule(), exit: chosenExit(), costPct: costFor(data.market), live, now: asOfTime(Math.floor(Date.now() / 1000), data.quoteTime) });
}

/** Turns off price sources this PC has no keys for. */
function offerSources(config: Awaited<ReturnType<typeof getConfig>>) {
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
function askForKey(reason: string) {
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
function welcome() {
  if (stored('welcomed', false)) return;
  save('welcomed', true);
  toast('Welcome! New here? Open Learn for a 2-minute guide.');
}

function start() {
  createIcons({ icons: { AlignJustify, ArrowRight, ArrowUpRight, CircleDashed, Equal, Eraser, ListPlus, MoveDiagonal, MoveUpRight, Bell, BookOpen, Camera, ChartCandlestick, Crosshair, Ellipsis, Eye, Globe, History, Layers, LayoutGrid, List, Magnet, Maximize, Minus, NotebookPen, PanelLeft, PanelRight, PencilRuler, Play, Redo2, RefreshCw, Rewind, Ruler, Search, SeparatorVertical, RotateCcw, Settings, SkipForward, SlidersHorizontal, Sparkles, SquareDashed, Target, Trash2, TrendingUp, Type, Undo2, X } });

  bindDisplay(redrawColours);
  bindActivity();
  bindHeader();
  bindPages();
  bindPanes();
  watchBars();
  bindTrades();
  bindIndicators();
  $('indicator-list').append(...INDICATORS.flatMap(([, , name, help]) => [h('dt', {}, name), h('dd', {}, help)]));
  syncCallBar = bindCallBar(ruleChanged);
  bindChartControls();
  syncClock = bindClock(redrawTimes);
  bindDrawingTools({
    addAlert: (level, last) => alerts.add(state.symbol, level, last),
    openPlanner: (plan) => { current.preview = plan; drawPlanner(plan); setView('planner'); drawCharts(); },
    askAi: (picture) => { coach.attach(picture); setView('coach'); },
  });
  coach = setupCoach(chartSummary, () => current.data && current.analysis && { last: current.data.five.at(-1)?.close ?? NaN, side: current.analysis.side, live: current.live === 'live' });

  startMarketStatus();
  followAddress('replace');
  drawCharts();
  welcome();

  getConfig().then((config) => {
    offerSources(config);
    coach.showAi(config.ai, config.aiReady);
    void load();
    // Catch alerts that were crossed while the app was closed.
    void alerts.check();
    // Record finished paper trades before their price history ages out.
    void watchTrades();
  }).catch((e: Error & { status?: number }) => (e.status === 401 ? askForKey(e.message) : notice(e.message)));

  startLive(() => void load(state.symbol, true), () => showMood(moodNow(), true));
  // A phone that loses signal must say so, and catch up the moment it returns.
  addEventListener('offline', () => { showMood('old'); notice('No internet. The prices on screen are not updating.'); });
  addEventListener('online', () => { notice(''); void load(state.symbol, Boolean(current.data)); });
  // Coming back to the tab should not show old prices while waiting for the next refresh.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && current.data) void load(state.symbol, true); });
  // A full refresh once a minute keeps indicators and signals right.
  setInterval(() => {
    if (!document.hidden) {
      void load(state.symbol, true);
      refreshWatchCalls();
    }
    void watchTrades();
    // Alerts are checked even when the tab is in the background.
    void alerts.check();
  }, 60_000);
}

start();
