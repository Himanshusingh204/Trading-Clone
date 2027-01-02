// Draws everything that depends on the open symbol, and redraws it when a rule or setting changes.
import { tfLabel } from '../../../shared/markets.ts';
import { DAY } from '../../../shared/chartdata.ts';
import { tradingViewUrl } from '../../../shared/links.ts';
import type { Plan } from '../../../shared/strategy.ts';
import { createAlerts } from '../data/alerts.ts';
import { drawCharts, dropTrade, locate, stopReplay } from '../chart/chart-area.ts';
import { asOfTime } from '../../../shared/freshness.ts';
import { summary } from '../../../shared/summary.ts';
import { setupCoach } from '../panels/ai-help.ts';
import { $, h } from '../ui/dom.ts';
import { renderMarkets } from '../pages/markets.ts';
import { addPaperTrade, renderJournal } from '../pages/practice.ts';
import { read, renderPlan } from '../panels/signal.ts';
import { renderWatchlist } from '../panels/stock-list.ts';
import { openPastTest, renderBacktest } from '../pages/past-test.ts';
import { renderPlanner } from '../panels/planner.ts';
import { drawQuote } from '../ui/quote.ts';
import { renderSmc } from '../panels/smc.ts';
import { chosenExit, chosenRule, costFor, current, market, save, state } from '../data/state.ts';
import { toast } from '../ui/toast.ts';
import { closeTrade, tradeEvents } from '../panels/trade-list.ts';
import { drawTradingView } from '../chart/tradingview.ts';
import { notice } from '../ui/notice.ts';
import { PAGES, openView, onPhone, setView, viewEvents } from '../ui/navigation.ts';

export const alerts = createAlerts(() => state.source, notice);
/** Set once at start-up, by `main.ts`. */
export const parts: {
  coach: ReturnType<typeof setupCoach>;
  syncCallBar: () => void;
  syncClock: () => void;
  /** Opens another symbol. */
  open: (symbol: string) => void;
} = { coach: undefined!, syncCallBar: () => {}, syncClock: () => {}, open: () => {} };
/** Our chart or TradingView's. */
export const tradingView = { on: false };
/** The last answer shown, so a new setup is announced only once. */
export const calls: { last: string | null } = { last: null };
/** Gives the open Planner the newest reading. */
export let plannerLive: ReturnType<typeof renderPlanner> | undefined;

function said(message: string) {
  toast(message);
  return message;
}

/** Each view draws its own content as it opens. */
viewEvents.entered = (view, before) => {
  if (view !== 'markets') $('explore').replaceChildren();
  else if (before !== 'markets' || !$('explore').childElementCount) {
    renderMarkets(
      () => decodeURIComponent(tradingViewUrl(state.symbol).split('symbol=')[1]),
      (symbol) => { setView('chart'); parts.open(symbol); },
    );
  }
  if (view === 'watch') drawWatchlist();
  if (view === 'journal') void renderJournal();
  if (view === 'test' || view === 'results') {
    // One Past test for both places, so filters and ticks are kept when it moves.
    if (view === 'results') $('results').append($('test'));
    else document.querySelector('#test-page .page-foot')!.before($('test'));
    openPastTest();
  }
};

/** Our own chart, not TradingView's, as only ours can show the app's levels and trades. */
function ownChart() {
  if (!tradingView.on) return;
  tradingView.on = false;
  drawTradingView(false, state.symbol);
}

export function showPlan(plan: Plan) {
  ownChart();
  dropTrade();
  stopReplay();
  current.preview = plan;
  state.layout = 'single';
  setView('chart');
  drawCharts();
  locate();
}

export function viewFrame(tf: number) {
  ownChart();
  stopReplay();
  state.tf = tf;
  state.layout = 'single';
  // On a computer the chart is already beside the tab being read.
  if (onPhone() || PAGES[openView()]) setView('chart');
  drawCharts();
  locate();
}

/** A trade opens on the chart; closing it returns to the list it came from. */
export function bindTrades() {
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
export function drawPastTest() {
  if (!current.data) return;
  renderBacktest(current.data, { ruled: () => ruleChanged(), costed: () => ruleChanged(true), open: (symbol) => parts.open(symbol) });
}

export function drawWatchlist() {
  const open = (symbol: string) => {
    // On a phone the list fills the screen, so show the chart that was asked for.
    if (document.body.dataset.view === 'watch') setView('chart');
    parts.open(symbol);
  };
  renderWatchlist(market(), state.source, state.watch[market()], open, (list) => {
    state.watch[market()] = list;
    save('watch', state.watch);
    drawWatchlist();
  }, state.symbol);
}

/** The timeframe buttons double as the agreement display. */
export function drawSummary() {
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

export function drawPlanner(marked?: Plan) {
  const { data, analysis, live } = current;
  if (!data || !analysis) return;
  plannerLive = renderPlanner({
    data, analysis, live, marked,
    show: showPlan,
    practice: async (plan, qty) => said(await addPaperTrade(data, plan, qty)),
    prompt: (mine, out) => void parts.coach.prompt('check', mine, out),
  });
  alerts.draw();
}

export function drawSignal(quiet: boolean, fresh: boolean) {
  const { data, analysis, live } = current;
  const panel = $('plan');
  // A background refresh must not steal focus from someone typing, or close opened details.
  if (!data || !analysis || (quiet && panel.contains(document.activeElement))) return;
  const opened = [...panel.querySelectorAll('details')].map((d) => d.open);
  renderPlan(data, analysis, live,
    async (qty) => said(await addPaperTrade(data, analysis.plan!, qty)),
    (out) => void parts.coach.prompt('plan', '', out),
    (button, out) => void parts.coach.plan(button, out),
    viewFrame);
  panel.querySelectorAll('details').forEach((d, i) => (d.open = !fresh && !!opened[i]));
}

/** The SMC tab for the open symbol. */
export function drawSmc() {
  if (!current.data) return;
  renderSmc({
    show: showPlan,
    view: viewFrame,
    practice: async (plan, qty) => said(await addPaperTrade(current.data!, plan, qty)),
    changed: () => ruleChanged(),
  });
}

/** One entry rule, exit plan and cost drive every page, so changing one redraws them all. */
export function ruleChanged(keepTest = false) {
  parts.syncCallBar();
  const { data } = current;
  if (!data) return;
  const { analysis, state: live } = read(data);
  Object.assign(current, { analysis, live, preview: null });
  calls.last = live === 'live' ? analysis.side : null;
  dropTrade();
  drawCharts();
  drawSignal(false, true);
  drawSmc();
  drawPlanner();
  if (!keepTest) drawPastTest();
  drawWatchlist();
}

/** Everything that holds colours of its own is drawn again after a display setting changes. */
export function redrawColours() {
  drawTradingView(tradingView.on, state.symbol);
  drawCharts();
  if (openView() === 'markets') { $('explore').replaceChildren(); setView('markets', 'keep'); }
  drawPastTest();
}

/** Every time on screen follows the chosen clock. */
export function redrawTimes() {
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

/** Everything the AI is told about the chart on screen. */
export function chartSummary() {
  const { data, analysis, live } = current;
  if (!data || !analysis) return '';
  return summary(data, analysis, { rule: chosenRule(), exit: chosenExit(), costPct: costFor(data.market), live, now: asOfTime(Math.floor(Date.now() / 1000), data.quoteTime) });
}
