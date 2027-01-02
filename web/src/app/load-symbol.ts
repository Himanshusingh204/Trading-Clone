// Fetches a symbol, keeps it fresh and handles search.
import { candidates, shortName } from '../../../shared/symbols.ts';
import { findSymbols, getCandles, recentCandles } from '../data/api.ts';
import { clearCharts, drawCharts, dropTrade, stopReplay, tickCharts } from '../chart/chart-area.ts';
import { drawMarketStatus } from '../ui/market-status.ts';
import { note, showMood } from '../ui/activity.ts';
import { $, h } from '../ui/dom.ts';
import { forgetUndone } from '../chart/drawing-tools.ts';
import { renderJournal } from '../pages/practice.ts';
import { VERDICT, read } from '../panels/signal.ts';
import { price, when } from '../ui/format.ts';
import { drawQuote } from '../ui/quote.ts';
import { updateSmc } from '../panels/smc.ts';
import { current, market, press, save, state } from '../data/state.ts';
import { stream } from '../data/coin-stream.ts';
import { notify, toast } from '../ui/toast.ts';
import { drawTradingView } from '../chart/tradingview.ts';
import { notice } from '../ui/notice.ts';
import { PAGES, openView, setView } from '../ui/navigation.ts';
import { parts, tradingView, calls, plannerLive, drawPastTest, drawWatchlist, drawSummary, drawPlanner, drawSignal, drawSmc } from './redraw.ts';

/** Only the answer to the newest load is used. */
let request = 0;
/** Counts what you asked for, so a slow search does not replace a later choice. Background refreshes do not count. */
let picks = 0;

/** Tells the user when a symbol they are watching turns into a setup. */
function announceSetup(quiet: boolean) {
  const { analysis, live } = current;
  const call = live === 'live' ? analysis?.side ?? null : null;
  if (quiet && call && call !== calls.last) {
    const message = `${shortName(state.symbol)}: ${VERDICT[call]} at ${price(analysis!.price)}. Check the past test before acting.`;
    toast(message);
    void notify('Sangam signal', message);
  }
  calls.last = call;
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
export async function load(symbol = state.symbol, quiet = false) {
  const id = ++request;
  if (!quiet) picks++;
  const switching = symbol !== current.data?.symbol || state.source !== current.data?.source;
  state.symbol = symbol;
  // A line from another market has different trading hours, so it does not carry over.
  if (current.compared && current.compared.market !== market()) {
    current.compared = null;
    $<HTMLInputElement>('versus').value = '';
  }
  drawTradingView(tradingView.on, state.symbol);
  press($('markets'), 'market', market());
  parts.syncClock();
  drawMarketStatus();
  $<HTMLInputElement>('symbol').value = symbol;
  if (!quiet) notice('');
  showMood('busy');
  if (switching) clearScreen(symbol);

  try {
    const kept = switching && !quiet ? recentCandles(symbol, state.source) : null;
    const data = kept ?? await getCandles(symbol, state.source);
    const compared = quiet ? current.compared : null;
    const line = compared && await getCandles(compared.symbol, state.source).catch(() => compared);
    if (id !== request) return;
    // The line may have been removed or changed while the answer was on its way.
    if (line && current.compared === compared) current.compared = line;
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

export const moodNow = () => (current.live === 'live' ? 'live' : current.live === 'closed' ? 'closed' : 'old');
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
export async function find(text: string) {
  if (!text || text === finding) return;
  // Past test can follow the search; the other pages have nothing to show for a symbol.
  if (PAGES[openView()] && openView() !== 'test') setView('chart');
  finding = text;
  const mine = ++picks;
  try {
    notice('');
    let reason = '';
    for (const symbol of candidates(text, market())) {
      try {
        await getCandles(symbol, state.source);
        if (mine !== picks) return;
        return await load(symbol);
      } catch (error) {
        reason = (error as Error).message;
        const { status } = error as { status?: number };
        if (status !== 404 && status !== 400) break;
      }
    }
    const matches = await findSymbols(text).catch(() => []);
    if (mine !== picks) return;
    $<HTMLInputElement>('symbol').value = state.symbol;
    if (!matches.length) return notice(reason || `Nothing found for "${text}".`);
    notice(`"${text}" is not an exact symbol. Did you mean: `, ...matches.map((m) =>
      h('button', { type: 'button', title: m.symbol, onclick: () => { notice(''); void load(m.symbol); } }, `${m.name} (${m.symbol})`)));
  } finally {
    if (finding === text) finding = '';
  }
}
