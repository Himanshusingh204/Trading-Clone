import {
  AreaSeries, BarSeries, BaselineSeries, CandlestickSeries, HistogramSeries, LineSeries, LineStyle, createChart, createSeriesMarkers,
  type IChartApi, type IPriceLine, type ISeriesMarkersPluginApi, type SeriesMarker, type Time, type ISeriesApi, type UTCTimestamp,
} from 'lightweight-charts';
import { heikinAshi, renko } from '../../../shared/chartdata.ts';
import { Marks, textScale, type Mark } from './trade-marks.ts';
import { Shapes } from './drawing-layer.ts';
import type { Trade } from '../../../shared/backtest.ts';
import { fillTime, snapTime, type Drawing, type Point } from '../../../shared/draw.ts';
import type { Turn } from '../../../shared/reversal.ts';
import type { SmcPicture } from '../../../shared/smc.ts';
import { fibLevels } from '../../../shared/planner.ts';
import { adx, atr, bollinger, cci, donchian, ema, ichimoku, keltner, macd, mfi, obv, parabolicSar, pivots, previousDay, rsi, sma, stochastic, supertrend, vwap, williamsR } from '../../../shared/indicators.ts';
import { decimals, tzOffset } from '../../../shared/markets.ts';
import { clockShift } from '../ui/clock.ts';
import type { Plan } from '../../../shared/strategy.ts';
import type { Candle, MarketId } from '../../../shared/types.ts';

export type ChartStyle = 'candles' | 'heikin' | 'bars' | 'line' | 'area' | 'hollow' | 'baseline' | 'renko';
/** `running` means its end is not known on this chart yet. */
export type ChartTrade = Trade & { running?: boolean };
/** Every indicator, in menu order: where it is drawn, its name, what it tells you, and its colour in the menu. */
export const INDICATORS = [
  ['ema20', 'price', 'EMA 20', 'Short average. Price above it: buyers have the upper hand.', '--ema20'],
  ['ema50', 'price', 'EMA 50', 'Middle average. The usual line for the trend.', '--ema50'],
  ['ema200', 'price', 'EMA 200', 'Long average. Above it is often called a bull market.', '--ema200'],
  ['sma50', 'price', 'SMA 50', 'Plain average of the last 50 candles.', '--ema50'],
  ['sma200', 'price', 'SMA 200', 'Plain average of the last 200 candles.', '--ema200'],
  ['vwap', 'price', 'VWAP', 'Average price paid today. Needs volume, so indices have none.', '--brand'],
  ['bb', 'price', 'Bollinger bands', 'Normal range around the average. Narrow bands often come before a big move.', ''],
  ['keltner', 'price', 'Keltner channel', 'Range of 2 ATR around the average.', ''],
  ['donchian', 'price', 'Donchian channel', 'Highest high and lowest low of the last 20 candles.', ''],
  ['supertrend', 'price', 'Supertrend', 'One line that flips when the trend turns.', ''],
  ['sar', 'price', 'Parabolic SAR', 'Dots that trail the trend, often used to trail a stop.', ''],
  ['ichimoku', 'price', 'Ichimoku cloud', 'Conversion and base lines with the cloud between two leading lines.', ''],
  ['prevday', 'price', 'Previous day high, low, close', 'Levels many traders watch. Intraday charts only.', ''],
  ['pivots', 'price', 'Pivot points', 'P, R1, R2, S1, S2 from the previous day. Intraday charts only.', ''],
  ['volume', 'price', 'Volume', 'How many were traded in each candle.', ''],
  ['rsi', 'below', 'RSI', 'Strength from 0 to 100. Above 70 is hot, below 30 is cold.', ''],
  ['macd', 'below', 'MACD', 'Gap between two averages: momentum and its turns.', ''],
  ['stoch', 'below', 'Stochastic', 'Where price sits in its recent range, 0 to 100.', ''],
  ['willr', 'below', 'Williams %R', 'Like Stochastic, from -100 to 0.', ''],
  ['cci', 'below', 'CCI', 'Beyond +100 or -100: far from the recent average.', ''],
  ['adx', 'below', 'ADX (trend strength)', 'Above 25 usually means a trend, either way.', ''],
  ['atr', 'below', 'ATR', 'Typical size of one candle. Helps set a stop that is not too close.', ''],
  ['obv', 'below', 'On-balance volume', 'Volume added on rises and taken away on falls.', ''],
  ['mfi', 'below', 'Money flow (MFI)', 'RSI that also weighs volume.', ''],
] as const;
export type Toggle = (typeof INDICATORS)[number][0];

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function themeOptions() {
  return {
    layout: { background: { color: css('--surface') }, textColor: css('--muted'), fontFamily: 'IBM Plex Sans, sans-serif', fontSize: 12 * textScale(), panes: { separatorColor: css('--line') } },
    grid: { vertLines: { color: css('--grid') }, horzLines: { color: css('--grid') } },
    rightPriceScale: { borderColor: css('--line') },
    timeScale: { borderColor: css('--line'), timeVisible: true, secondsVisible: false },
  };
}

/** The library draws in UTC, so times are shifted to the clock the user chose. */
const at = (time: number, market: MarketId) => (time + clockShift(time, market)) as UTCTimestamp;

export class PriceChart {
  private chart: IChartApi;
  private host: HTMLElement;
  private candles: ISeriesApi<'Candlestick'>;
  private lines: ISeriesApi<any>[] = [];
  private priceLines: IPriceLine[] = [];
  private viewKey = '';
  private bars: Candle[] = [];
  /** What is really drawn: the same as `bars`, except for Renko, which has far fewer bricks. */
  private drawn: Candle[] = [];
  /** The series whose newest point follows live prices. */
  private lead: { series: ISeriesApi<any>; line: boolean } | null = null;
  /** Day and week candles belong to an exchange's date, whatever clock is shown. */
  daily = false;
  private at(time: number) {
    return this.daily ? ((time + tzOffset(time, this.market)) as UTCTimestamp) : at(time, this.market);
  }
  /** Runs when the user drags or zooms, which ends Auto. */
  moved = () => {};
  private market: MarketId = 'IN';
  style: ChartStyle = 'candles';
  /** A second symbol drawn as a line on its own left-hand scale. */
  compare: { label: string; bars: Candle[] } | null = null;

  /** Moves only the newest candle, for live prices. */
  tick(b: Candle) {
    if (this.lead) this.lead.series.update(this.lead.line ? { time: this.at(b.time), value: b.close } : { time: this.at(b.time), open: b.open, high: b.high, low: b.low, close: b.close });
    // Heikin Ashi and Renko are worked out from finished prices, so they follow with the next refresh.
    if (this.style === 'heikin' || this.style === 'renko') return;
    this.candles.update({ time: this.at(b.time), open: b.open, high: b.high, low: b.low, close: b.close });
  }
  drawings: Drawing[] = [];
  /** Smart Money zones and breaks found on this chart's own candles. */
  smc: SmcPicture | null = null;
  /** Confirmed reversals: from the tip of the move to the candle that broke the other way. */
  turns: Turn[] = [];
  /** Back-tested trades: an arrow at the entry, a square at the exit. */
  trades: ChartTrade[] = [];
  /** Words beside the trades. Off on long timeframes, where trades sit too close together. */
  tradeText = true;
  /** The one trade drawn with its stop and target; the others are hidden meanwhile. */
  focus: Trade | null = null;
  private arrows?: ISeriesMarkersPluginApi<Time>;
  private shapes = new Shapes();
  private marks = new Marks();

  private compact: boolean;

  /** `compact` hides level labels on small tiles; `logo` shows the library's required attribution. */
  constructor(host: HTMLElement, compact = false, logo = true) {
    this.compact = compact;
    this.host = host;
    this.chart = createChart(host, { autoSize: true, ...themeOptions() });
    this.chart.applyOptions({ layout: { attributionLogo: logo } });
    this.candles = this.chart.addSeries(CandlestickSeries, {});
    this.candles.attachPrimitive(this.marks);
    this.candles.attachPrimitive(this.shapes);
    let from: [number, number] | null = null;
    host.addEventListener('pointerdown', (e) => (from = [e.clientX, e.clientY]));
    host.addEventListener('pointerup', () => (from = null));
    host.addEventListener('pointermove', (e) => { if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 6) this.moved(); });
    host.addEventListener('touchmove', () => this.moved(), { passive: true });
    host.addEventListener('wheel', () => this.moved(), { passive: true });
  }

  /** Undoes any dragging of the price scales, so every candle in view fits the height. */
  fitPrices() {
    this.chart.panes().forEach((_, i) => this.chart.priceScale('right', i).applyOptions({ autoScale: true }));
    if (this.compare && !this.compact) this.chart.priceScale('left').applyOptions({ autoScale: true });
  }

  private barAt(time: unknown): Candle | undefined {
    return this.bars.find((b) => this.at(b.time) === time);
  }

  /** Clicks are reported in real time and price, snapped to the nearest candle. */
  onPoint(handler: (point: Point, x: number, y: number) => void) {
    const host = this.host;
    let down: [number, number] | null = null;
    host.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
    host.addEventListener('pointerup', (e) => {
      // A drag pans the chart; only a still press is a click.
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
      const box = host.getBoundingClientRect();
      const x = e.clientX - box.left - this.chart.priceScale('left').width();
      const logical = x <= this.chart.timeScale().width() ? this.chart.timeScale().coordinateToLogical(x) : null;
      const price = this.candles.coordinateToPrice(e.clientY - box.top);
      const bar = logical === null ? undefined : this.drawn[Math.max(0, Math.min(this.drawn.length - 1, Math.round(logical)))];
      if (bar && price !== null) handler({ time: bar.time, price }, x, e.clientY - box.top);
    });
  }

  /** Which drawing is at this spot: its place in `drawings`, or -1. */
  drawingAt(x: number, y: number, near: number): number {
    return this.shapes.hit(x, y, near);
  }

  /** Reports the bar under the pointer, or the latest one when the pointer is away. */
  onHover(handler: (bar: Candle | undefined) => void) {
    this.chart.subscribeCrosshairMove((e) => handler(this.barAt(e.time) ?? this.bars.at(-1)));
  }

  /** Show the bars from `from` to the newest. */
  showFrom(from: number) {
    const start = this.drawn.findIndex((b) => b.time >= (this.bars[from]?.time ?? 0));
    this.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, start) - 1, to: this.drawn.length + 2 });
  }

  /** Puts one trade in the middle of the picture, with candles before and after it. */
  showTrade(t: Trade) {
    const index = (time: number) => Math.max(0, this.drawn.findLastIndex((b) => b.time <= time));
    const from = index(t.entryTime);
    const to = index(t.exitTime);
    this.chart.timeScale().setVisibleLogicalRange({ from: from - 30, to: Math.max(to + 20, from + 45) });
  }

  /** The newest candles, as many as stay readable at this width. */
  showLatest() {
    const shown = Math.round(Math.min(130, Math.max(45, this.host.clientWidth / 7.5)));
    this.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, this.drawn.length - shown), to: this.drawn.length + 4 });
  }

  /** Zones and breaks first, then the trades on top of them. */
  private drawMarks(plan: Plan | null) {
    const { bars, market, smc, focus } = this;
    const up = css('--candle-up');
    const down = css('--candle-down');
    const color = (side: 'long' | 'short') => (side === 'long' ? up : down);
    const text = (label: string) => (this.compact ? undefined : label);
    const marks: Mark[] = [];
    // With one trade open, keep only what led to it: the zone or sweep of the signal candle, and the break before it.
    const signal = focus ? bars[bars.findLastIndex((b) => b.time <= focus.entryTime) - 1]?.time : undefined;
    const caused = (m: { from: number; to: number | null }) => signal === undefined || (m.from < signal && (m.to === null || m.to >= signal));
    const breaks = focus?.rule === 'reversal' ? [] : signal === undefined ? smc?.breaks ?? [] : (smc?.breaks ?? []).filter((b) => b.to <= signal).slice(-1);
    const sweeps = (smc?.sweeps ?? []).filter((s) => signal === undefined || s.to === signal);
    for (const z of (smc?.zones ?? []).filter(caused)) {
      const kind = z.kind === 'ob' ? 'order block' : 'gap';
      marks.push({ from: z.from, to: z.to, y1: z.low, y2: z.high, color: color(z.side), box: true, dash: z.kind === 'fvg', faint: z.to !== null, label: focus ? text(z.kind === 'ob' ? 'Order block' : 'Gap') : z.to === null ? text(`${z.side === 'long' ? 'Buy' : 'Sell'} zone (${kind})`) : undefined });
    }
    for (const b of breaks) marks.push({ from: b.from, to: b.to, y1: b.price, y2: b.price, color: color(b.side), label: text(b.change ? 'CHoCH' : 'BOS') });
    for (const s of sweeps) marks.push({ from: s.from, to: s.to, y1: s.price, y2: s.price, color: css('--brand'), dash: true, label: text('Sweep') });

    // Far enough from the candles to leave room for the words beside a trade's arrow.
    for (const t of signal === undefined ? this.turns : this.turns.filter((t) => focus!.rule === 'reversal' && t.confirmed === signal)) {
      marks.push({ from: t.time, to: t.confirmed, y1: t.tip, y2: t.broke, color: color(t.side), label: text(`Reversal ${t.side === 'long' ? 'up' : 'down'}`), shift: t.side === 'long' ? 32 : -20 });
    }

    const arrows: SeriesMarker<Time>[] = [];
    const shown: ChartTrade[] = focus ? [focus] : this.trades;
    const quiet = this.compact || !this.tradeText;
    for (const t of shown) {
      const from = snapTime(bars, t.entryTime);
      if (from === null) continue;
      const open = t.running || t.reason === 'end of data';
      const result = open ? css('--muted') : t.r > 0 ? up : down;
      // One label for the whole trade: what it was and how it ended.
      arrows.push({
        time: this.at(from), position: t.side === 'long' ? 'belowBar' : 'aboveBar', shape: t.side === 'long' ? 'arrowUp' : 'arrowDown',
        color: result, text: quiet ? '' : `${t.side === 'long' ? 'Buy' : 'Sell'} ${open ? 'open' : Math.abs(t.r) < 0.05 ? 'even' : `${t.r > 0 ? 'won' : 'lost'} ${Math.abs(t.r).toFixed(1)}R`}`,
      });
      const half = t.first && fillTime(bars, t.first.time, t.first.price);
      if (half) arrows.push({ time: this.at(half), position: 'atPriceMiddle', price: t.first!.price, shape: 'circle', color: up, size: 0.6 });
      if (t.running) continue;
      const to = fillTime(bars, t.exitTime, open || t.reason === 'day end' ? null : t.exit)!;
      marks.push({ from, to, y1: t.entry, y2: t.exit, color: result, dash: true });
      arrows.push({ time: this.at(to), position: 'atPriceMiddle', price: t.exit, shape: 'square', color: result, size: 0.7 });
    }
    if (focus) {
      const from = snapTime(bars, focus.entryTime);
      const to = snapTime(bars, focus.exitTime);
      if (from !== null && to !== null) {
        marks.push({ from, to, y1: focus.entry, y2: focus.target, color: up, box: true }, { from, to, y1: focus.entry, y2: focus.stop, color: down, box: true });
      }
    }
    this.arrows ??= createSeriesMarkers<Time>(this.candles, []);
    this.arrows.setMarkers(arrows.sort((a, b) => Number(a.time) - Number(b.time)));

    const index = (time: number) => bars.findLastIndex((b) => b.time <= time);
    const keep = focus ? { prices: [focus.entry, focus.stop, focus.target], from: index(focus.entryTime), to: index(focus.exitTime) }
      : plan ? { prices: plan.pending ? [plan.entry, plan.stop] : [plan.entry, plan.stop, plan.target1, plan.target2], from: bars.length - 3, to: Infinity }
      : null;
    this.marks.set(marks, (t) => this.at(t), keep);
  }

  /** Keep the newest bar in view, used while replaying. */
  follow() {
    this.chart.timeScale().scrollToPosition(4, false);
  }

  picture(): HTMLCanvasElement {
    return this.chart.takeScreenshot();
  }

  render(bars: Candle[], market: MarketId, on: Set<Toggle>, plan: Plan | null, viewKey: string) {
    this.bars = bars;
    this.market = market;
    this.chart.applyOptions(themeOptions());
    const up = css('--candle-up');
    const down = css('--candle-down');
    // In line and area styles the candles stay, invisibly, to carry the price lines and clicks.
    const hollow = this.style === 'hollow';
    const solid = this.style === 'renko' || this.style === 'candles' || this.style === 'heikin' || hollow;
    const averaged = this.style === 'renko' || this.style === 'heikin';
    const clear = 'rgba(0,0,0,0)';
    const digits = decimals(bars.at(-1)?.close ?? 100);
    this.candles.applyOptions({
      priceFormat: { type: 'price', precision: digits, minMove: 10 ** -digits },
      upColor: solid ? up : clear, downColor: solid ? down : clear, wickUpColor: solid ? up : clear, wickDownColor: solid ? down : clear,
      // These two styles draw averaged prices, so the real last price gets its own line below.
      lastValueVisible: !averaged, priceLineVisible: !averaged,
      borderVisible: hollow, borderUpColor: up, borderDownColor: down,
      // Hollow candles: rising ones are only outlined.
      ...(hollow ? { upColor: clear } : {}),
    });
    // Brick size is a typical candle's range, so it suits every price level.
    const brick = bars.slice(-100).reduce((sum, b) => sum + b.high - b.low, 0) / Math.min(100, bars.length || 1);
    // Indicators are drawn on ordinary candles and would not line up with bricks.
    if (this.style === 'renko') on = new Set();
    this.drawn = this.style === 'heikin' ? heikinAshi(bars) : this.style === 'renko' ? renko(bars, brick) : bars;
    this.lead = null;
    this.candles.setData(this.drawn.map((b) => ({ time: this.at(b.time), open: b.open, high: b.high, low: b.low, close: b.close })));

    for (const s of this.lines) this.chart.removeSeries(s);
    this.lines = [];
    while (this.chart.panes().length > 1) this.chart.removePane(this.chart.panes().length - 1);

    const closes = bars.map((b) => b.close);
    const line = (values: number[], color: string, pane = 0) => {
      const series = this.chart.addSeries(LineSeries, {
        color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
      }, pane);
      series.setData(values.flatMap((v, i) => (Number.isNaN(v) ? [] : [{ time: this.at(bars[i].time), value: v }])));
      this.lines.push(series);
      return series;
    };
    if (this.style === 'bars') {
      const series = this.chart.addSeries(BarSeries, { upColor: up, downColor: down, priceLineVisible: false, lastValueVisible: false });
      series.setData(bars.map((b) => ({ time: this.at(b.time), open: b.open, high: b.high, low: b.low, close: b.close })));
      this.lines.push(series);
      this.lead = { series, line: false };
    }
    this.chart.applyOptions({ leftPriceScale: { visible: !!this.compare && !this.compact } });
    if (this.compare && bars.length) {
      const other = this.chart.addSeries(LineSeries, { priceScaleId: 'left', color: css('--brand'), lineWidth: 2, priceLineVisible: false, title: this.compare.label });
      other.setData(this.compare.bars.filter((b) => b.time >= bars[0].time).map((b) => ({ time: this.at(b.time), value: b.close })));
      this.lines.push(other);
    }
    if (this.style === 'line') this.lead = { series: line(closes, css('--ema20')), line: true };
    if (this.style === 'baseline' && closes.length) {
      const base = this.chart.addSeries(BaselineSeries, { baseValue: { type: 'price', price: closes[0] }, topLineColor: up, bottomLineColor: down, priceLineVisible: false, lastValueVisible: false });
      base.setData(bars.map((b) => ({ time: this.at(b.time), value: b.close })));
      this.lines.push(base);
      this.lead = { series: base, line: true };
    }
    if (this.style === 'area') {
      const color = css('--ema20');
      const area = this.chart.addSeries(AreaSeries, { lineColor: color, topColor: color + '44', bottomColor: color + '00', lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
      area.setData(bars.map((b) => ({ time: this.at(b.time), value: b.close })));
      this.lines.push(area);
      this.lead = { series: area, line: true };
    }
    if (on.has('ema20')) line(ema(closes, 20), css('--ema20'));
    if (on.has('ema50')) line(ema(closes, 50), css('--ema50'));
    if (on.has('ema200')) line(ema(closes, 200), css('--ema200'));
    if (on.has('bb')) {
      const b = bollinger(closes);
      for (const values of [b.upper, b.mid, b.lower]) line(values, css('--muted')).applyOptions({ lineWidth: 1 });
    }
    if (on.has('vwap')) line(vwap(bars, market), css('--brand')).applyOptions({ lineStyle: LineStyle.Dashed });
    if (on.has('supertrend')) {
      const st = supertrend(bars);
      const series = this.chart.addSeries(LineSeries, { lineWidth: 2, lineStyle: LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      series.setData(st.line.flatMap((v, i) => (Number.isNaN(v) ? [] : [{ time: this.at(bars[i].time), value: v, color: st.dir[i] > 0 ? up : down }])));
      this.lines.push(series);
    }
    if (on.has('volume') && bars.some((b) => b.volume > 0)) {
      const volume = this.chart.addSeries(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false });
      volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      volume.setData(bars.map((b) => ({ time: this.at(b.time), value: b.volume, color: (b.close >= b.open ? up : down) + '55' })));
      this.lines.push(volume);
    }
    if (on.has('rsi')) {
      const series = line(rsi(closes), css('--ema200'), 1);
      for (const level of [70, 30]) series.createPriceLine({ price: level, color: css('--muted'), lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false });
    }
    if (on.has('donchian')) {
      const d = donchian(bars);
      for (const edge of [d.upper, d.lower]) line(edge, css('--muted')).applyOptions({ lineWidth: 1 });
    }
    for (const [key, title, color, values] of [
      ['stoch', 'Stoch', '--ema20', stochastic], ['adx', 'ADX', '--ema50', adx], ['atr', 'ATR', '--ema200', atr], ['cci', 'CCI', '--ema20', cci],
      ['willr', '%R', '--ema50', williamsR], ['obv', 'OBV', '--ema200', obv], ['mfi', 'MFI', '--ema20', mfi],
    ] as const) {
      if (on.has(key)) line(values(bars), css(color), this.chart.panes().length).applyOptions({ title });
    }
    if (on.has('sma50')) line(sma(closes, 50), css('--ema50')).applyOptions({ lineStyle: LineStyle.Dashed });
    if (on.has('sma200')) line(sma(closes, 200), css('--ema200')).applyOptions({ lineStyle: LineStyle.Dashed });
    if (on.has('keltner')) {
      const k = keltner(bars);
      for (const values of [k.upper, k.mid, k.lower]) line(values, css('--muted')).applyOptions({ lineWidth: 1, lineStyle: LineStyle.Dashed });
    }
    if (on.has('sar')) {
      const sar = parabolicSar(bars);
      const dots = this.chart.addSeries(LineSeries, { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      dots.setData(sar.line.flatMap((v, i) => (Number.isNaN(v) ? [] : [{ time: this.at(bars[i].time), value: v, color: sar.dir[i] > 0 ? up : down }])));
      this.lines.push(dots);
    }
    if (on.has('ichimoku')) {
      const cloud = ichimoku(bars);
      line(cloud.conversion, css('--ema20')).applyOptions({ lineWidth: 1 });
      line(cloud.base, css('--ema50')).applyOptions({ lineWidth: 1 });
      line(cloud.spanA, up + '99').applyOptions({ lineWidth: 1 });
      line(cloud.spanB, down + '99').applyOptions({ lineWidth: 1 });
    }
    if (on.has('macd')) {
      const pane = this.chart.panes().length;
      const m = macd(closes);
      const histogram = this.chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pane);
      histogram.setData(m.histogram.flatMap((v, i) => (Number.isNaN(v) ? [] : [{ time: this.at(bars[i].time), value: v, color: (v >= 0 ? up : down) + '88' }])));
      this.lines.push(histogram);
      line(m.line, css('--ema20'), pane);
      line(m.signal, css('--ema50'), pane);
    }
    // Every indicator gets its own strip, and the candles keep most of the height.
    this.chart.panes().forEach((p, i, all) => p.setStretchFactor(i ? 0.25 : Math.max(1, all.length * 0.25)));

    // Bricks have no fixed time, so nothing can be pinned to them.
    if (this.style === 'renko') Object.assign(this, { smc: null, turns: [], trades: [], focus: null });
    this.drawMarks(plan);

    for (const l of this.priceLines) this.candles.removePriceLine(l);
    this.priceLines = [];
    if (averaged && bars.length) this.priceLines.push(this.candles.createPriceLine({ price: bars.at(-1)!.close, title: this.compact ? '' : 'Price', color: css('--muted'), lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true }));
    // Yesterday's levels mean nothing on a chart whose candles are days or weeks.
    const yesterday = !this.daily && (on.has('prevday') || on.has('pivots')) ? previousDay(bars, market) : null;
    if (yesterday) {
      const levels: [number, string][] = [];
      if (on.has('prevday')) levels.push([yesterday.high, 'Prev high'], [yesterday.low, 'Prev low'], [yesterday.close, 'Prev close']);
      if (on.has('pivots')) levels.push(...Object.entries(pivots(yesterday)).map(([name, value]): [number, string] => [value, name.toUpperCase()]));
      for (const [price, title] of levels) {
        this.priceLines.push(this.candles.createPriceLine({ price, title: this.compact ? '' : title, color: css('--muted'), lineWidth: 1, lineStyle: LineStyle.LargeDashed, axisLabelVisible: false }));
      }
    }

    const { focus } = this;
    if (focus) {
      for (const [price, title, color] of [[focus.entry, 'Entry', css('--muted')], [focus.stop, 'Stop', down], [focus.target, 'Final target', up]] as const) {
        this.priceLines.push(this.candles.createPriceLine({ price, title: this.compact ? '' : title, color, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: !this.compact }));
      }
    } else if (plan) {
      const levels: [number, string, string][] = [
        [plan.entry, 'Entry', css('--muted')], [plan.stop, 'Stop', down],
        [plan.target1, plan.target2 === plan.target1 ? 'Take profit' : plan.half ? 'Close half' : 'Target 1', up],
      ];
      if (plan.target2 !== plan.target1) levels.push([plan.target2, 'Final target', up]);
      for (const [price, title, color] of levels) {
        this.priceLines.push(this.candles.createPriceLine({
          price, color, title: this.compact ? '' : plan.pending ? `Wait: ${title}` : title, lineWidth: 2, lineStyle: plan.pending ? LineStyle.Dotted : LineStyle.Dashed, axisLabelVisible: !this.compact,
        }));
      }
    }

    for (const d of this.drawings) {
      if (d.type === 'level') {
        this.priceLines.push(this.candles.createPriceLine({ price: d.price, color: css('--ema200'), lineWidth: 2, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: '' }));
        continue;
      }
      if (d.type === 'fib') {
        for (const level of fibLevels(d.a.price, d.b.price)) {
          this.priceLines.push(this.candles.createPriceLine({ price: level.price, color: css('--brand'), lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: !this.compact, title: String(level.ratio) }));
        }
        continue;
      }
    }
    this.shapes.set(this.drawings, bars, (t) => this.at(t), { line: css('--ema200'), fill: css('--ema200') + '22', text: css('--ink') });

    // Keep the user's zoom across refreshes; reset only when the symbol or timeframe changes.
    if (viewKey !== this.viewKey) {
      this.fitPrices();
      this.viewKey = viewKey;
      if (focus) this.showTrade(focus);
      else this.showLatest();
    }
  }

  remove() {
    this.chart.remove();
  }
}

export function equityChart(host: HTMLElement, points: { time: number; value: number }[], market: MarketId) {
  const chart = createChart(host, { autoSize: true, ...themeOptions(), handleScroll: false, handleScale: false });
  const color = css('--ema20');
  const series = chart.addSeries(AreaSeries, { lineColor: color, topColor: color + '44', bottomColor: color + '00', lineWidth: 2, priceLineVisible: false });
  // Several trades can close on one bar; keep the last value per timestamp.
  const byTime = new Map(points.map((p) => [at(p.time, market), p.value]));
  series.setData([...byTime].map(([time, value]) => ({ time, value })));
  series.createPriceLine({ price: 100, color: css('--muted'), lineStyle: LineStyle.Dashed, lineWidth: 1, title: 'Start', axisLabelVisible: false });
  chart.timeScale().fitContent();
  return chart;
}
