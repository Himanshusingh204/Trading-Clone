// The drawing tools on the left of the chart: lines, boxes, notes, measuring and price alerts.
import { barsFor, snapPrice } from '../../shared/chartdata.ts';
import { measure, type Drawing, type Point } from '../../shared/draw.ts';
import type { Plan } from '../../shared/strategy.ts';
import { chartEvents, chartPicture, drawCharts, hint } from './chartview.ts';
import { $, h } from './dom.ts';
import { signed } from './panels.ts';
import { FINAL_R } from '../../shared/signal.ts';
import { current, intervalLabel, press, save, state } from './state.ts';
import { toast } from './toast.ts';

type Actions = {
  addAlert: (price: number, last: number) => void;
  openPlanner: (plan: Plan) => void;
  askAi: (picture: Blob) => void;
};

let tool = '';
/** The first click of a two-click tool. */
let first: Point | null = null;
let magnet = false;
let undone: Drawing[] = [];

function pickTool(next: string) {
  tool = next;
  first = null;
  press($('tools'), 'tool', tool);
  hint(tool === 'level' || tool === 'alert' ? 'Click the chart at the price you want to mark.' : tool ? 'Click the first point.' : '');
}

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

function clicked(point: Point, actions: Actions) {
  const { data, analysis } = current;
  if (!tool || !data) return;
  const bars = barsFor(data, data.market, state.tf);
  const bar = bars.find((b) => b.time === point.time);
  if (magnet && bar) point = { time: point.time, price: snapPrice(bar, point.price) };

  // One-click tools.
  if (tool === 'level') return addDrawing({ type: 'level', price: point.price });
  if (tool === 'vline') return addDrawing({ type: 'vline', a: point });
  if (tool === 'text') {
    pickTool('');
    return askText(point);
  }
  if (tool === 'alert') {
    if (analysis) actions.addAlert(point.price, analysis.price);
    return pickTool('');
  }

  // Two-click tools.
  if (!first) {
    first = point;
    return hint(tool === 'position' ? 'Now click your stop loss price.' : 'Now click the second point.');
  }
  if (tool === 'trend' || tool === 'fib' || tool === 'ray' || tool === 'rect') return addDrawing({ type: tool, a: first, b: point });
  if (tool === 'position') return planFromClicks(first.price, point.price, actions);

  const m = measure(bars, first, point);
  pickTool('');
  hint(`${signed(m.pct, '%')} (${signed(m.diff)}) over ${m.candles} candles of ${intervalLabel(state.tf)}`);
}

/** Connects the tool buttons. Called once at start. */
export function bindDrawingTools(actions: Actions) {
  chartEvents.click = (point) => clicked(point, actions);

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
