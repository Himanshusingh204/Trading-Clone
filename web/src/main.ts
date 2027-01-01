// Starting point: switches pages, loads a symbol and connects the header.
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import './styles.css';
import {
  AlignJustify, ArrowUpRight, Bell, Camera, ChartCandlestick, CircleQuestionMark, Crosshair, Eye, Globe, LayoutGrid, List,
  Magnet, Maximize, Minus, NotebookPen, PencilRuler, Play, Redo2, RefreshCw, Rewind, Ruler, Search, SeparatorVertical,
  Settings, SkipForward, SlidersHorizontal, Sparkles, SquareDashed, Target, Trash2, TrendingUp, Type, Undo2, X,
  createIcons,
} from 'lucide';
import { DEFAULT_SYMBOLS, MARKETS, tfLabel } from '../../shared/markets.ts';
import type { MarketId } from '../../shared/types.ts';
import { DAY } from '../../shared/chartdata.ts';
import { scenarios } from '../../shared/planner.ts';
import { tradingViewUrl } from '../../shared/links.ts';
import { candidates, shortName } from '../../shared/symbols.ts';
import type { Plan } from '../../shared/strategy.ts';
import { createAlerts } from './alerts.ts';
import { bindCallBar } from './callbar.ts';
import { findSymbols, getCandles, getConfig } from './api.ts';
import type { ChartStyle, Toggle } from './chart.ts';
import { bindChartControls, clearCharts, drawCharts, dropTrade, layerSwitch, locate, stopReplay, tickCharts } from './chartview.ts';
import { setupCoach } from './coach.ts';
import { bindClock } from './clock.ts';
import { bindDisplay } from './display.ts';
import { $, h } from './dom.ts';
import { bindDrawingTools, forgetUndone } from './drawing.ts';
import { renderMarkets } from './explore.ts';
import { startLive } from './live.ts';
import { addPaperTrade, renderJournal, settleAll } from './journal.ts';
import { VERDICT, price, read, renderPlan, renderWatchlist, when } from './panels.ts';
import { openPastTest, renderBacktest } from './pasttest.ts';
import { renderPlanner } from './planner.ts';
import { drawQuote } from './quote.ts';
import { renderSmc, updateSmc } from './smc.ts';
import { RULES } from '../../shared/smc.ts';
import { EXITS, EXIT_IDS } from '../../shared/signal.ts';
import { suggestions } from './search.ts';
import { chosenExit, current, market, press, save, state, stored } from './state.ts';
import { stream } from './stream.ts';
import { notify, toast } from './toast.ts';
import { closeTrade, tradeEvents } from './trades.ts';
import { drawTradingView } from './tradingview.ts';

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

type Page = 'chart' | 'markets' | 'guide';

const openPage = (): Page => (!$('explore').hidden ? 'markets' : !$('guide').hidden ? 'guide' : 'chart');

function showPage(page: Page) {
  document.querySelector('main')!.hidden = page !== 'chart';
  $('explore').hidden = page !== 'markets';
  $('guide').hidden = page !== 'guide';
  for (const b of document.querySelectorAll<HTMLElement>('.nav button')) {
    if (b.dataset.page === page) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  if (page !== 'markets') return $('explore').replaceChildren();
  renderMarkets(
    () => decodeURIComponent(tradingViewUrl(state.symbol).split('symbol=')[1]),
    (symbol) => { setView('chart'); void load(symbol); },
  );
}

/** A view is a side panel on a computer, or a full screen on a phone. Markets and the guide are whole pages. */
function setView(view: string) {
  press(document.querySelector<HTMLElement>('.dock')!, 'view', view);
  if (view === 'markets' || view === 'guide') return showPage(view);
  if (openPage() !== 'chart') showPage('chart');
  document.body.dataset.view = view;
  const panel = view === 'chart' ? 'plan' : view;
  for (const b of document.querySelectorAll<HTMLElement>('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.view === panel));
  if (view === 'watch') drawWatchlist();
  if (view === 'journal') void renderJournal();
  if (view === 'test') openPastTest();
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
  if (onPhone()) setView('chart');
  drawCharts();
  locate();
}

const onPhone = () => matchMedia('(max-width: 900px)').matches;

/** On a phone a trade opens the chart screen; closing it returns to the list it came from. */
function bindTrades() {
  let from = '';
  tradeEvents.opened = () => {
    ownChart();
    if (!onPhone() || document.body.dataset.view === 'chart') return;
    from = document.body.dataset.view ?? '';
    setView('chart');
  };
  tradeEvents.closed = () => {
    if (from && onPhone()) setView(from);
    from = '';
  };
}

/** The Past test tab for the open symbol. */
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
    practice: (plan, qty) => said(addPaperTrade(data, plan, qty)),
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
    (qty) => said(addPaperTrade(data, analysis.plan!, qty)),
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
    practice: (plan, qty) => said(addPaperTrade(current.data!, plan, qty)),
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
  $<HTMLInputElement>('symbol').value = symbol;
  if (!quiet) notice('');
  if (switching) clearScreen(symbol);

  try {
    const data = await getCandles(symbol, state.source);
    if (quiet && current.compared) current.compared = await getCandles(current.compared.symbol, state.source).catch(() => current.compared);
    if (id !== request) return;
    const fresh = !current.data;
    const { analysis, state: live } = read(data);
    Object.assign(current, { data, analysis, live });
    save('symbol', symbol);
    stream(() => current.data, () => current.replay !== null, (next) => { drawQuote(next); tickCharts(next); });
    announceSetup(quiet);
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
    if (document.body.dataset.view === 'journal') void renderJournal();
  } catch (error) {
    if (id !== request) return;
    if (current.data) return keepOldPrices((error as Error).message);
    $('charts').replaceChildren();
    notice((error as Error).message);
  }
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
  if (openPage() !== 'chart') setView('chart');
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
  if (openPage() === 'markets') showPage('markets');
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
      if (openPage() !== 'chart') setView('chart');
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
  for (const b of document.querySelectorAll<HTMLElement>('.nav button')) b.addEventListener('click', () => setView(b.dataset.page!));
  for (const b of document.querySelectorAll<HTMLElement>('.tabs button, .dock button, [data-go]')) {
    b.addEventListener('click', () => setView(b.dataset.view ?? b.dataset.go!));
  }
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
  $('help').addEventListener('click', () => setView('guide'));
  // The guide's table of contents scrolls instead of changing the address, which may hold the access key.
  for (const b of document.querySelectorAll<HTMLElement>('[data-scroll]')) {
    b.addEventListener('click', () => $(b.dataset.scroll!).scrollIntoView());
  }
}

/** The "Indicators" menu. */
function bindIndicators() {
  const names: [Toggle, string, string][] = [['ema20', 'EMA 20', '--ema20'], ['ema50', 'EMA 50', '--ema50'], ['ema200', 'EMA 200', '--ema200'], ['bb', 'Bollinger bands', ''], ['vwap', 'VWAP', '--brand'], ['supertrend', 'Supertrend', ''], ['volume', 'Volume', ''], ['rsi', 'RSI', ''], ['macd', 'MACD', ''], ['stoch', 'Stochastic', ''], ['adx', 'ADX (trend strength)', ''], ['donchian', 'Donchian channel', '']];
  $('toggles').append(...names.map(([key, label, color]) => {
    const box = h('input', { type: 'checkbox', checked: state.toggles.has(key) });
    box.addEventListener('change', () => {
      if (box.checked) state.toggles.add(key);
      else state.toggles.delete(key);
      save('toggles', [...state.toggles]);
      drawCharts();
    });
    return h('label', {}, box, color && h('span', { class: 'swatch', style: `background:var(${color})` }), label);
  }));

  $('toggles').prepend(layerSwitch('smc', 'SMC zones and breaks'), layerSwitch('turns', 'Reversals (where price turned)'), layerSwitch('trades', 'Past trades (entry and exit)'));

  const style = $<HTMLSelectElement>('style');
  style.value = state.style;
  style.addEventListener('change', () => { state.style = style.value as ChartStyle; save('style', state.style); drawCharts(); });
  $('tvmode').addEventListener('click', () => { tradingViewOn = !tradingViewOn; stopReplay(); drawTradingView(tradingViewOn, state.symbol); });
}

/** Everything the AI is told about the chart on screen. */
function chartSummary() {
  const { data, analysis } = current;
  if (!data || !analysis) return '';
  const frames = analysis.frames.map((f) => `${f.label}: score ${f.reading ? Math.round(f.reading.score) : 'n/a'}, RSI ${f.reading ? f.reading.rsi.toFixed(0) : 'n/a'}`).join('\n');
  const whatIf = scenarios(analysis, 100000, 1, 1, chosenExit()).map((s) => `${s.side} at ${s.entry.toFixed(2)}, stop ${s.stop.toFixed(2)}, final target ${s.target2.toFixed(2)}${s.withTrend ? '' : ' (against or without the trend)'}`).join('; ');
  return [
    `Symbol ${data.symbol} (${MARKETS[data.market].label}), source ${data.source}`,
    `Price ${analysis.price}`,
    `Support ${analysis.support}, resistance ${analysis.resistance}`,
    frames,
    `Higher timeframes: ${analysis.bias.state}, allowed direction ${analysis.bias.side ?? 'none'}`,
    `Rule verdict: ${analysis.side ?? 'wait'}${analysis.rule ? ` from ${RULES[analysis.rule].name}` : ''} (${analysis.reason})`,
    ...analysis.waiting.map((w) => `Waiting for: ${w.text}`),
    ...(analysis.plan ? [`Rule plan: ${JSON.stringify(analysis.plan)} (${EXITS[chosenExit()].steps.join(' ')})`] : []),
    `What-if levels (not back-tested): ${whatIf}`,
  ].join('\n');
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
  toast('Welcome! New here? Press "?" at the top for a 2-minute guide.');
}

function start() {
  createIcons({ icons: { AlignJustify, ArrowUpRight, Bell, Camera, ChartCandlestick, CircleQuestionMark, Crosshair, Eye, Globe, LayoutGrid, List, Magnet, Maximize, Minus, NotebookPen, PencilRuler, Play, Redo2, RefreshCw, Rewind, Ruler, Search, SeparatorVertical, Settings, SkipForward, SlidersHorizontal, Sparkles, SquareDashed, Target, Trash2, TrendingUp, Type, Undo2, X } });

  bindDisplay(redrawColours);
  bindHeader();
  bindPages();
  bindTrades();
  bindIndicators();
  syncCallBar = bindCallBar(ruleChanged);
  bindChartControls();
  syncClock = bindClock(redrawTimes);
  bindDrawingTools({
    addAlert: (level, last) => alerts.add(state.symbol, level, last),
    openPlanner: (plan) => { current.preview = plan; drawPlanner(plan); setView('planner'); drawCharts(); },
    askAi: (picture) => { coach.attach(picture); setView('coach'); },
  });
  coach = setupCoach(chartSummary, () => current.analysis?.price ?? NaN);

  setView('chart');
  drawCharts();
  welcome();

  getConfig().then((config) => {
    offerSources(config);
    coach.showAi(config.ai, config.aiReady);
    void load();
    // Catch alerts that were crossed while the app was closed.
    void alerts.check();
    // Record finished paper trades before their price history ages out.
    void settleAll();
  }).catch((e: Error & { status?: number }) => (e.status === 401 ? askForKey(e.message) : notice(e.message)));

  startLive(() => void load(state.symbol, true));
  // Coming back to the tab should not show old prices while waiting for the next refresh.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && current.data) void load(state.symbol, true); });
  // A full refresh once a minute keeps indicators and signals right.
  setInterval(() => {
    if (!document.hidden) void load(state.symbol, true);
    // Alerts are checked even when the tab is in the background.
    void alerts.check();
  }, 60_000);
}

start();
