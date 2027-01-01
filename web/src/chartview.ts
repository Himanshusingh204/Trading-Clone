// The chart area: one large chart or all six, date ranges, replay and compare.
import { TIMEFRAMES } from '../../shared/markets.ts';
import { DAY, WEEK, barsFor, rangeStart } from '../../shared/chartdata.ts';
import { closeTime, closedOnly, secondsToClose } from '../../shared/resample.ts';
import { asOfTime } from '../../shared/freshness.ts';
import { reversal } from '../../shared/reversal.ts';
import { picture } from '../../shared/smc.ts';
import type { Trade } from '../../shared/backtest.ts';
import type { Point } from '../../shared/draw.ts';
import { candidates, shortName } from '../../shared/symbols.ts';
import type { Candle, SymbolData } from '../../shared/types.ts';
import { getCandles } from './api.ts';
import { chartCall } from './callbar.ts';
import { PriceChart, type ChartTrade } from './chart.ts';
import { $, h } from './dom.ts';
import { price, tone } from './panels.ts';
import { chosenRule, current, intervalLabel, market, press, save, state, type Layer } from './state.ts';
import { toast } from './toast.ts';

let charts: { tf: number; chart: PriceChart; tag: HTMLElement }[] = [];
let builtFor = '';
let replayTimer: number | undefined;

/** The drawing tools plug in here to hear about clicks on the chart. */
export const chartEvents = { click: (_point: Point) => {} };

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
    const overlay = grid ? [] : [h('div', { class: 'ohlc' }), h('div', { class: 'hint', role: 'status' })];
    host.append(h('div', { class: 'tile' }, canvas, tag, ...overlay));
    const chart = new PriceChart(canvas, grid, !grid || i === 0);
    if (!grid) {
      chart.onPoint((point) => chartEvents.click(point));
      chart.onHover(legend);
    }
    return { tf, chart, tag };
  });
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

/** A tick box for something the app draws by itself. Boxes for the same layer stay in step. */
export function layerSwitch(layer: Layer, label: string) {
  const box = h('input', { type: 'checkbox', checked: state.layers.has(layer), 'data-layer': layer });
  box.addEventListener('change', () => {
    if (box.checked) state.layers.add(layer);
    else state.layers.delete(layer);
    save('drawn', [...state.layers]);
    for (const other of document.querySelectorAll<HTMLInputElement>(`[data-layer=${layer}]`)) other.checked = box.checked;
    drawCharts();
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
  if (trade) {
    stopReplay();
    state.tf = 15;
    state.layout = 'single';
  }
  drawCharts();
  if (trade) charts[0]?.chart.showTrade(trade);
  else charts[0]?.chart.showLatest();
}

export function drawCharts() {
  $('compare').setAttribute('aria-pressed', String(state.layout === 'grid'));
  press($('tfs'), 'tf', state.layout === 'grid' ? '' : String(state.tf));
  save('view', state.layout);
  save('tf', state.tf);
  const wanted: number[] = state.layout === 'grid' ? [...TIMEFRAMES] : [state.tf];
  if (builtFor !== wanted.join()) buildTiles(wanted);
  $('tools').hidden = state.layout === 'grid';

  const { data, analysis, compared, replay, preview } = current;
  if (!data || !analysis) return;
  // The strip above the chart decides what is drawn; nothing is shown during replay.
  const call = chartCall();
  const lines = replay !== null ? null : preview ?? call;
  for (const c of charts) {
    const all = barsFor(data, data.market, c.tf);
    const bars = replay === null ? all : all.slice(0, replay);
    c.chart.style = state.style;
    c.chart.compare = compared && { label: shortName(compared.symbol), bars: barsFor(compared, compared.market, c.tf) };
    c.chart.drawings = current.drawingsHidden ? [] : state.drawings[data.symbol] ?? [];
    c.chart.smc = state.layers.has('smc') ? pictureOf(data, c.tf, bars) : null;
    c.chart.turns = state.layers.has('turns') || current.trade?.rule === 'reversal' ? turnsOf(data, c.tf, bars) : [];
    c.chart.trades = state.layers.has('trades') ? tradesUpTo(analysis.trades, bars, c.tf, data) : [];
    c.chart.tradeText = c.tf <= 15;
    c.chart.focus = replay === null && c.tf < DAY ? current.trade : null;
    c.chart.render(bars, data.market, state.toggles, lines, `${data.symbol}:${c.tf}`);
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
  builtFor = '';
  charts.forEach((c) => c.chart.remove());
  charts = [];
  $('charts').replaceChildren(h('p', { class: 'muted' }, message));
  chartCall();
}

/** Moves only the newest candle, for live prices. */
export function tickCharts(data: SymbolData) {
  for (const c of charts) {
    const newest = c.tf < DAY ? barsFor(data, data.market, c.tf).at(-1) : undefined;
    if (!newest) continue;
    c.chart.tick(newest);
    const shown = c.tag.querySelector('small');
    if (shown) shown.textContent = price(newest.close);
  }
}

/** A picture of the first chart, for saving or asking AI about. */
export const chartPicture = (use: (blob: Blob) => void) => charts[0]?.chart.picture().toBlob((blob) => blob && use(blob));

function showRange(tf: number, days: number) {
  if (!current.data) return;
  stopReplay();
  state.tf = tf;
  state.layout = 'single';
  drawCharts();
  charts[0]?.chart.showFrom(rangeStart(barsFor(current.data, current.data.market, tf), days));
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
}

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
  $('tfs').append(...[WEEK, DAY, ...TIMEFRAMES].map((tf) => h('button', { type: 'button', 'data-tf': tf, onclick: () => { stopReplay(); state.tf = tf; state.layout = 'single'; drawCharts(); } }, intervalLabel(tf))));
  $('ranges').append(...RANGES.map(([label, tf, days]) => h('button', { type: 'button', onclick: () => showRange(tf, days) }, label)));
  $('replay').addEventListener('click', () => (current.replay === null ? startReplay() : stopReplay()));
  $('step').addEventListener('click', () => { pauseReplay(); stepReplay(); });
  $('play').addEventListener('click', () => {
    if (replayTimer) return pauseReplay();
    replayTimer = window.setInterval(stepReplay, 700);
  });
  $('stop-replay').addEventListener('click', stopReplay);
  $('compare').addEventListener('click', () => { state.layout = state.layout === 'grid' ? 'single' : 'grid'; drawCharts(); });
  $('full').addEventListener('click', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.querySelector('.stage')!.requestFullscreen();
  });
  $<HTMLInputElement>('versus').addEventListener('change', (e) => void compareWith((e.target as HTMLInputElement).value.trim().toUpperCase()));
}
