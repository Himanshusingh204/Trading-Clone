// The chart area: one large chart or all six, date ranges, replay and compare.
import { TIMEFRAMES } from '../../../shared/markets.ts';
import { DAY, WEEK, barsFor, rangeStart } from '../../../shared/chartdata.ts';
import { closeTime, closedOnly, secondsToClose } from '../../../shared/resample.ts';
import { asOfTime } from '../../../shared/freshness.ts';
import { reversal } from '../../../shared/reversal.ts';
import { picture } from '../../../shared/smc.ts';
import type { Trade } from '../../../shared/backtest.ts';
import type { Point } from '../../../shared/draw.ts';
import { candidates, shortName } from '../../../shared/symbols.ts';
import type { Candle, SymbolData } from '../../../shared/types.ts';
import { getCandles } from '../data/api.ts';
import { chartCall } from '../panels/signal-strip.ts';
import { INDICATORS, PriceChart, type ChartTrade } from './price-chart.ts';
import { LocateFixed, Pause, Play } from 'lucide';
import { $, h, icon } from '../ui/dom.ts';
import { price, tone } from '../ui/format.ts';
import { chosenRule, current, intervalLabel, market, press, save, state, type Layer } from '../data/state.ts';
import { toast } from '../ui/toast.ts';

let charts: { tf: number; chart: PriceChart; tag: HTMLElement }[] = [];
let builtFor = '';
/** The date range button in use, if any. */
let range = '';
let replayTimer: number | undefined;

/** The drawing tools plug in here to hear about clicks on the chart. */
export const chartEvents = { click: (_point: Point, _x: number, _y: number) => {} };

/** The drawing under a spot on the large chart: its place in the saved list, or -1. */
export const drawingAt = (x: number, y: number, near: number) => charts[0]?.chart.drawingAt(x, y, near) ?? -1;

const RANGES: [label: string, tf: number, days: number][] = [['1D', 5, 1], ['5D', 30, 7], ['1M', 60, 31], ['3M', 240, 92], ['6M', DAY, 183], ['1Y', DAY, 366], ['All', WEEK, 3660]];

/** Short help written over the chart, mostly while a drawing tool is in use. */
export function hint(text: string) {
  const host = document.querySelector('#charts .hint');
  if (host) host.textContent = text;
}

/** Open, high, low and close of the candle under the pointer. */
function legend(bar: { open: number; high: number; low: number; close: number } | undefined) {
  const host = document.querySelector('#charts .ohlc');
  if (!host || !bar) return;
  const cls = tone(bar.close - bar.open);
  host.replaceChildren(...(['open', 'high', 'low', 'close'] as const).map((key) =>
    h('span', {}, `${key[0].toUpperCase()} `, h('b', { class: cls }, price(bar[key])))));
}

/** Creates the empty chart boxes. Only needed when the layout or timeframe changes. */
function buildTiles(wanted: number[]) {
  charts.forEach((c) => c.chart.remove());
  builtFor = wanted.join();
  const grid = state.layout === 'grid';
  const host = $('charts');
  host.className = `charts ${state.layout}`;
  host.replaceChildren();
  charts = wanted.map((tf, i) => {
    const canvas = h('div', { class: 'canvas' });
    const tag = h('button', {
      class: 'tag', type: 'button', title: grid ? 'Enlarge' : 'Show all six',
      onclick: () => { state.layout = grid ? 'single' : 'grid'; state.tf = tf; drawCharts(); },
    });
    const overlay = grid ? [] : [
      h('button', { class: 'locate', type: 'button', 'aria-pressed': 'true', title: 'Bring the chart back to the right place and size', onclick: locate }, icon(LocateFixed), 'Auto'),
      h('div', { class: 'ohlc' }), h('div', { class: 'hint', role: 'status' })];
    host.append(h('div', { class: 'tile' }, canvas, tag, ...overlay));
    const chart = new PriceChart(canvas, grid, !grid || i === 0);
    if (!grid) {
      chart.onPoint((point, x, y) => chartEvents.click(point, x, y));
      chart.onHover(legend);
      chart.moved = () => setAuto(false);
    }
    return { tf, chart, tag };
  });
}

const setAuto = (on: boolean) => document.querySelector('#charts .locate')?.setAttribute('aria-pressed', String(on));

/** Finds the right place again after dragging or zooming: the open trade, the chosen dates, or the newest candles. */
export function locate() {
  if (!current.data) return;
  for (const c of charts) {
    c.chart.fitPrices();
    if (current.trade && current.replay === null) c.chart.showTrade(current.trade);
    else if (current.replay !== null) { c.chart.showLatest(); c.chart.follow(); }
    else if (range) c.chart.showFrom(rangeStart(barsFor(current.data, current.data.market, c.tf), RANGES.find(([label]) => label === range)![2]));
    else c.chart.showLatest();
  }
  setAuto(true);
}

/** Only candles that have finished, so nothing drawn from them can change later. */
function finished(data: SymbolData, tf: number, bars: Candle[] = barsFor(data, data.market, tf)) {
  const now = asOfTime(Math.floor(Date.now() / 1000), data.quoteTime);
  return tf < DAY ? closedOnly(bars, tf, data.market, now) : bars.slice(0, -1);
}

/** What the SMC rules see on one timeframe. */
export const pictureOf = (data: SymbolData, tf: number, bars?: Candle[]) => picture(finished(data, tf, bars), chosenRule());

/** Confirmed reversals on one timeframe, oldest first. */
export const turnsOf = (data: SymbolData, tf: number, bars?: Candle[]) => reversal(finished(data, tf, bars)).turns;

/** Trades as they were known when the last candle on the chart closed, so replay never gives away an ending. */
function tradesUpTo(trades: Trade[], bars: Candle[], tf: number, data: SymbolData): ChartTrade[] {
  const last = bars.at(-1);
  if (!last || tf >= DAY) return [];
  const end = closeTime(last, tf, data.market);
  return trades.filter((t) => t.entryTime < end).map((t) => (t.exitTime + 900 <= end || current.replay === null ? t : { ...t, running: true, first: t.first && t.first.time + 900 <= end ? t.first : undefined }));
}

/** The "Show" dropdown: ready-made mixes of the layers. */
const SHOWN: Record<string, [name: string, layers: Layer[]]> = {
  clean: ['Only prices', []],
  trades: ['Past trades', ['trades']],
  smc: ['SMC zones', ['smc']],
  turns: ['Reversals', ['turns']],
  all: ['Everything', ['smc', 'trades', 'turns']],
};

function syncMarks() {
  const mix = [...state.layers].sort().join();
  $<HTMLSelectElement>('marks').value = Object.keys(SHOWN).find((id) => [...SHOWN[id][1]].sort().join() === mix) ?? 'own';
  $('marks-note').hidden = !state.layers.has('trades') || state.tf >= DAY;
}

function saveLayers() {
  save('marks', [...state.layers]);
  for (const box of document.querySelectorAll<HTMLInputElement>('[data-layer]')) box.checked = state.layers.has(box.dataset.layer as Layer);
  drawCharts();
}

/** A tick box for something the app draws by itself. Boxes for the same layer stay in step. */
export function layerSwitch(layer: Layer, label: string) {
  const box = h('input', { type: 'checkbox', checked: state.layers.has(layer), 'data-layer': layer });
  box.addEventListener('change', () => {
    if (box.checked) state.layers.add(layer);
    else state.layers.delete(layer);
    saveLayers();
  });
  return h('label', { class: 'check' }, box, label);
}

/** Forgets the past trade on screen, without drawing. */
export function dropTrade() {
  current.trade = null;
  $('tradebar').hidden = true;
}

/** One past trade in the middle of the 15m chart, or the newest candles again. */
export function showTrade(trade: Trade | null) {
  range = '';
  if (trade) {
    stopReplay();
    state.tf = 15;
    state.layout = 'single';
  }
  drawCharts();
  locate();
}

export function drawCharts() {
  $('compare').setAttribute('aria-pressed', String(state.layout === 'grid'));
  press($('tfs'), 'tf', state.layout === 'grid' ? '' : String(state.tf));
  // Another timeframe or layout is no longer the dates that were asked for.
  if (state.layout === 'grid' || RANGES.find(([label]) => label === range)?.[1] !== state.tf) range = '';
  press($('ranges'), 'range', range);
  syncMarks();
  save('view', state.layout);
  save('tf', state.tf);
  const wanted: number[] = state.layout === 'grid' ? [...TIMEFRAMES] : [state.tf];
  if (builtFor !== wanted.join()) buildTiles(wanted);
  $('tools').hidden = state.layout === 'grid';
  // Each indicator strip adds height, so the candles are never squeezed flat.
  const strips = state.layout === 'grid' ? 0 : INDICATORS.filter(([key, where]) => where === 'below' && state.toggles.has(key)).length;
  $('charts').style.minHeight = strips ? `${430 + strips * 90}px` : '';

  const { data, analysis, compared, replay, preview } = current;
  if (!data || !analysis) return;
  // The strip above the chart decides what is drawn; nothing is shown during replay.
  const call = chartCall();
  const lines = replay !== null ? null : preview ?? call;
  for (const c of charts) {
    const all = barsFor(data, data.market, c.tf);
    const bars = replay === null ? all : all.slice(0, replay);
    // Bricks have no fixed time, so an opened trade is shown on ordinary candles.
    c.chart.style = current.trade && state.style === 'renko' ? 'candles' : state.style;
    c.chart.daily = c.tf >= DAY;
    c.chart.compare = compared && { label: shortName(compared.symbol), bars: barsFor(compared, compared.market, c.tf) };
    c.chart.drawings = current.drawingsHidden ? [] : state.drawings[data.symbol] ?? [];
    c.chart.smc = state.layers.has('smc') ? pictureOf(data, c.tf, bars) : null;
    c.chart.turns = state.layers.has('turns') || current.trade?.rule === 'reversal' ? turnsOf(data, c.tf, bars) : [];
    c.chart.trades = state.layers.has('trades') ? tradesUpTo(analysis.trades, bars, c.tf, data) : [];
    c.chart.tradeText = c.tf <= 15;
    c.chart.focus = replay === null && c.tf < DAY ? current.trade : null;
    c.chart.render(bars, data.market, state.toggles, lines, `${data.symbol}:${c.tf}:${c.chart.style === 'renko'}`);
    c.tag.parentElement!.classList.toggle('two-scales', !!compared);
    if (state.layout === 'single') legend(bars.at(-1));

    const last = price(bars.at(-1)?.close ?? NaN);
    // The chart is a canvas: this is its text alternative.
    const box = c.tag.parentElement!.querySelector('.canvas')!;
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', `${data.name}, ${intervalLabel(c.tf)} price chart. Last price ${last}.`);
    c.tag.replaceChildren(intervalLabel(c.tf), h('small', { class: 'muted' }, last), h('small', { class: 'countdown' }));
  }
  tickCountdown();
}

/** Time left before each chart's forming candle is final. */
export function tickCountdown() {
  const { data, live, replay } = current;
  const now = Math.floor(Date.now() / 1000);
  for (const c of charts) {
    const host = c.tag.querySelector('.countdown');
    if (!host) continue;
    const left = data && live !== 'closed' && replay === null && c.tf !== WEEK ? secondsToClose(c.tf, data.market, now) : null;
    const two = (n: number) => String(n).padStart(2, '0');
    const hours = Math.floor((left ?? 0) / 3600);
    host.textContent = left === null ? '' : `⏱ ${hours ? `${hours}:` : ''}${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
  }
}

/** Removes the charts while another symbol loads. */
export function clearCharts(message: string) {
  builtFor = range = '';
  charts.forEach((c) => c.chart.remove());
  charts = [];
  $('charts').replaceChildren(h('p', { class: 'muted' }, message));
  chartCall();
}

/** Moves only the newest candle, for live prices. */
export function tickCharts(data: SymbolData) {
  for (const c of charts) {
    const newest = barsFor(data, data.market, c.tf).at(-1);
    if (!newest) continue;
    c.chart.tick(newest);
    const shown = c.tag.querySelector('small');
    if (shown) shown.textContent = price(newest.close);
  }
}

/** A picture of the first chart, for saving or asking AI about. */
export const chartPicture = (use: (blob: Blob) => void) => charts[0]?.chart.picture().toBlob((blob) => blob && use(blob));

function showRange(label: string, tf: number) {
  if (!current.data) return;
  stopReplay();
  state.tf = tf;
  state.layout = 'single';
  range = label;
  dropTrade();
  drawCharts();
  locate();
}

function startReplay() {
  const { data } = current;
  if (!data) return;
  dropTrade();
  state.layout = 'single';
  current.replay = Math.max(30, barsFor(data, data.market, state.tf).length - 120);
  $('player').hidden = false;
  drawCharts();
  charts[0]?.chart.follow();
  hint('Replay: the future is hidden. Press Play or Next candle.');
}

function stepReplay() {
  const { data, replay } = current;
  if (replay === null || !data) return;
  if (replay >= barsFor(data, data.market, state.tf).length) return pauseReplay();
  current.replay = replay + 1;
  drawCharts();
  charts[0]?.chart.follow();
}

function pauseReplay() {
  clearInterval(replayTimer);
  replayTimer = undefined;
  playLabel();
}

const playLabel = () => $('play').replaceChildren(icon(replayTimer ? Pause : Play), replayTimer ? 'Pause' : 'Play');

export function stopReplay() {
  if (current.replay === null) return;
  pauseReplay();
  current.replay = null;
  $('player').hidden = true;
  drawCharts();
}

export async function compareWith(text: string) {
  current.compared = null;
  for (const symbol of text ? candidates(text, market()) : []) {
    current.compared = await getCandles(symbol, state.source).catch(() => null);
    if (current.compared) break;
  }
  if (text && !current.compared) toast(`Nothing found to compare for "${text}".`);
  drawCharts();
}

/** Connects the buttons around the chart. Called once at start. */
export function bindChartControls() {
  $('tfs').append(...[WEEK, DAY, ...TIMEFRAMES].map((tf) => h('button', { type: 'button', 'data-tf': tf, onclick: () => { stopReplay(); range = ''; state.tf = tf; state.layout = 'single'; drawCharts(); locate(); } }, intervalLabel(tf))));
  $('ranges').append(...RANGES.map(([label, tf]) => h('button', { type: 'button', 'data-range': label, onclick: () => showRange(label, tf) }, label)));
  $('replay').addEventListener('click', () => (current.replay === null ? startReplay() : stopReplay()));
  $('step').addEventListener('click', () => { pauseReplay(); stepReplay(); });
  $('play').addEventListener('click', () => {
    if (replayTimer) return pauseReplay();
    replayTimer = window.setInterval(stepReplay, 700);
    playLabel();
  });
  playLabel();
  $('stop-replay').addEventListener('click', stopReplay);
  $('compare').addEventListener('click', () => { state.layout = state.layout === 'grid' ? 'single' : 'grid'; drawCharts(); });
  $('full').addEventListener('click', () => {
    const stage = document.querySelector('.stage')!;
    if (document.fullscreenElement) void document.exitFullscreen();
    // iPhones have no full screen for web pages.
    else if (!stage.requestFullscreen) toast('This browser has no full screen. Turn the phone sideways for a bigger chart.');
    else stage.requestFullscreen().catch(() => toast('The browser did not allow full screen here.'));
  });
  // Only what is inside the full-screen part can be seen, so messages move there too.
  document.addEventListener('fullscreenchange', () => (document.fullscreenElement ?? document.body).append($('toasts')));
  const marks = $<HTMLSelectElement>('marks');
  marks.append(...Object.entries(SHOWN).map(([id, [name]]) => h('option', { value: id }, name)), h('option', { value: 'own', hidden: true }, 'My own mix'));
  marks.addEventListener('change', () => { state.layers = new Set(SHOWN[marks.value]?.[1] ?? []); saveLayers(); });
  $<HTMLInputElement>('versus').addEventListener('change', (e) => void compareWith((e.target as HTMLInputElement).value.trim().toUpperCase()));
}
