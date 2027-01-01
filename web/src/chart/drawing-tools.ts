// The drawing tools on the left of the chart: lines, boxes, notes, measuring and price alerts.
import { barsFor, snapPrice } from '../../../shared/chartdata.ts';
import { measure, type Drawing, type Point } from '../../../shared/draw.ts';
import type { Plan } from '../../../shared/strategy.ts';
import { chartEvents, chartPicture, drawCharts, drawingAt, hint } from './chart-area.ts';
import { $, h } from '../ui/dom.ts';
import { signed } from '../ui/format.ts';
import { FINAL_R } from '../../../shared/signal.ts';
import { current, intervalLabel, press, save, state } from '../data/state.ts';
import { toast } from '../ui/toast.ts';

type Actions = {
  addAlert: (price: number, last: number) => void;
  openPlanner: (plan: Plan) => void;
  askAi: (picture: Blob) => void;
};

let tool = '';
/** The clicks so far of a tool that needs more than one. */
let points: Point[] = [];
let magnet = false;
let undone: Drawing[] = [];

function pickTool(next: string) {
  tool = next;
  points = [];
  press($('tools'), 'tool', tool);
  hint(STEPS[tool]?.[0] ?? '');
}

/** What to do at each click, written over the chart. The number of lines is the number of clicks. */
const STEPS: Record<string, string[]> = {
  level: ['Click the price to mark with a line across the chart.'],
  hray: ['Click where the line should start. It runs to the right.'],
  vline: ['Click the candle to mark.'],
  text: ['Click where the note should go.'],
  alert: ['Click the price you want to be told about.'],
  erase: ['Click a drawing to remove it.'],
  trend: ['Click the first low or high.', 'Now click the second.'],
  ray: ['Click the first point.', 'Now click the second. The line carries on to the right.'],
  extended: ['Click the first point.', 'Now click the second. The line runs both ways.'],
  arrow: ['Click where the arrow starts.', 'Now click where it points.'],
  rect: ['Click one corner of the zone.', 'Now click the opposite corner.'],
  ellipse: ['Click one corner around the area.', 'Now click the opposite corner.'],
  channel: ['Click the start of the trend line.', 'Now click its end.', 'Click the far side of the channel.'],
  fib: ['Click where the move started.', 'Now click where it ended.'],
  fibext: ['Click where the move started.', 'Now click where it ended.', 'Click where the pullback ended.'],
  position: ['Click your entry price.', 'Now click your stop loss price.'],
  measure: ['Click the first point.', 'Now click the second.'],
};

const drawingsHere = () => state.drawings[state.symbol] ?? [];

function keepDrawings(list: Drawing[]) {
  state.drawings[state.symbol] = list;
  save('drawings', state.drawings);
  drawCharts();
}

function addDrawing(drawing: Drawing) {
  undone = [];
  current.drawingsHidden = false;
  keepDrawings([...drawingsHere(), drawing]);
  pickTool('');
}

/** Redo history belongs to one symbol only. */
export function forgetUndone() {
  undone = [];
}

/** A small box on the chart instead of a browser dialog, which would freeze the page. */
function askText(point: Point) {
  const input = h('input', { class: 'note', maxlength: 60, placeholder: 'Type a note, then Enter', 'aria-label': 'Chart note' });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') input.remove();
    if (e.key === 'Enter' && input.value.trim()) {
      addDrawing({ type: 'text', a: point, text: input.value.trim() });
      input.remove();
    }
  });
  document.querySelector('#charts .tile')?.append(input);
  input.focus();
}

/** Long or short box: the first click is the entry, the second is the stop. */
function planFromClicks(entry: number, stop: number, actions: Actions) {
  pickTool('');
  if (entry === stop) return hint('Entry and stop cannot be the same price.');
  // Target starts at twice the risk; it can be changed in the Planner.
  const target = entry + FINAL_R * (entry - stop);
  actions.openPlanner({ side: stop < entry ? 'long' : 'short', entry, stop, target1: target, target2: target });
}

/** Removes the one drawing that was clicked, with a way back. */
function erase(x: number, y: number) {
  const before = drawingsHere();
  // A finger is less exact than a mouse.
  const at = current.drawingsHidden ? -1 : drawingAt(x, y, matchMedia('(pointer: coarse)').matches ? 18 : 8);
  if (at < 0) return hint('No drawing there. Click right on a line.');
  const { symbol } = state;
  keepDrawings(before.filter((_, i) => i !== at));
  toast('Drawing removed.', () => { state.drawings[symbol] = before; save('drawings', state.drawings); drawCharts(); });
}

function clicked(point: Point, x: number, y: number, actions: Actions) {
  const { data, analysis } = current;
  if (!tool || !data) return;
  if (tool === 'erase') return erase(x, y);
  const bars = barsFor(data, data.market, state.tf);
  const bar = bars.find((b) => b.time === point.time);
  if (magnet && bar) point = { time: point.time, price: snapPrice(bar, point.price) };
  points.push(point);
  if (points.length < STEPS[tool].length) return hint(STEPS[tool][points.length]);

  const [a, b, c] = points;
  const picked = tool;
  switch (picked) {
    case 'level': return addDrawing({ type: 'level', price: a.price });
    case 'vline': case 'hray': return addDrawing({ type: picked, a });
    case 'text':
      pickTool('');
      return askText(a);
    case 'alert':
      if (analysis) actions.addAlert(a.price, analysis.price);
      return pickTool('');
    case 'trend': case 'ray': case 'extended': case 'arrow': case 'rect': case 'ellipse': case 'fib':
      return addDrawing({ type: picked, a, b });
    case 'channel': case 'fibext': return addDrawing({ type: picked, a, b, c });
    case 'position': return planFromClicks(a.price, b.price, actions);
  }
  const m = measure(bars, a, b);
  pickTool('');
  hint(`${signed(m.pct, '%')} (${signed(m.diff)}) over ${m.candles} candles of ${intervalLabel(state.tf)}`);
}

/** Connects the tool buttons. Called once at start. */
export function bindDrawingTools(actions: Actions) {
  chartEvents.click = (point, x, y) => clicked(point, x, y, actions);

  for (const button of $('tools').querySelectorAll<HTMLElement>('[data-tool]')) {
    button.addEventListener('click', () => {
      button.closest('details')?.removeAttribute('open');
      pickTool(button.dataset.tool!);
    });
  }
  $('magnet').addEventListener('click', () => {
    magnet = !magnet;
    $('magnet').setAttribute('aria-pressed', String(magnet));
  });
  $('hide').addEventListener('click', () => {
    current.drawingsHidden = !current.drawingsHidden;
    $('hide').setAttribute('aria-pressed', String(current.drawingsHidden));
    drawCharts();
  });
  $('undo').addEventListener('click', () => {
    pickTool('');
    current.preview = null;
    const list = drawingsHere();
    if (list.length) undone.push(list.at(-1)!);
    keepDrawings(list.slice(0, -1));
  });
  $('redo').addEventListener('click', () => {
    const back = undone.pop();
    if (back) keepDrawings([...drawingsHere(), back]);
  });
  $('undraw').addEventListener('click', () => {
    pickTool('');
    current.preview = null;
    const before = drawingsHere();
    if (!before.length) return void toast('There are no drawings to remove on this chart.');
    const { symbol } = state;
    keepDrawings([]);
    toast(`Removed ${before.length} drawing${before.length > 1 ? 's' : ''}.`, () => { state.drawings[symbol] = before; save('drawings', state.drawings); drawCharts(); });
  });
  $('ask').addEventListener('click', () => chartPicture(actions.askAi));
  $('shot').addEventListener('click', () => chartPicture((blob) => {
    const url = URL.createObjectURL(blob);
    h('a', { href: url, download: `${state.symbol.replace('^', '')}-${intervalLabel(state.tf)}.png` }).click();
    URL.revokeObjectURL(url);
  }));
  pickTool('');
}
