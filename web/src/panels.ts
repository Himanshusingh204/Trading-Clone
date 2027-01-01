import { ListChecks, NotebookPen, Plus, Sparkles, Trash2, X } from 'lucide';
import { halfOf, steps } from '../../shared/planner.ts';
import { candlePattern } from '../../shared/indicators.ts';
import { closedOnly } from '../../shared/resample.ts';
import { buildFrames } from '../../shared/strategy.ts';
import { MARKETS, lotStep, money, tzOffset } from '../../shared/markets.ts';
import { asOfTime, freshness, type Freshness } from '../../shared/freshness.ts';
import { sizePosition, type Plan } from '../../shared/strategy.ts';
import { EXITS, analyze, backtest, unlessLate, type Analysis } from '../../shared/signal.ts';
import { RULES } from '../../shared/smc.ts';
import type { MarketId, SymbolData } from '../../shared/types.ts';
import { shortName } from '../../shared/symbols.ts';
import { tradingViewUrl } from '../../shared/links.ts';
import { LISTS } from '../../shared/universe.ts';
import { getCandles, recentCandles, getQuotes } from './api.ts';
import { note } from './activity.ts';
import { clockShift } from './clock.ts';
import { confluence } from './confluence.ts';
import { $, h, icon } from './dom.ts';
import { toast } from './toast.ts';
import { capitalFor, chosenExit, chosenRule, costFor, riskPct as savedRisk } from './state.ts';

export const price = (v: number) => (Number.isFinite(v) ? money(v) : 'n/a');
export const signed = (v: number, unit = '') => `${v > 0 ? '+' : ''}${v.toFixed(2)}${unit}`;
export const tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : 'muted');
export const when = (time: number, market: MarketId) =>
  new Date((time + clockShift(time, market)) * 1000).toLocaleString('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export const VERDICT = { long: 'Buy setup', short: 'Sell setup', wait: 'Wait' } as const;

export const NOT_LIVE = { closed: 'Market closed', stale: 'Data is old' } as const;

/** The verdict for one symbol, using only candles the provider has really finished. */
export function read(data: SymbolData) {
  const now = Math.floor(Date.now() / 1000);
  const analysis = analyze(data, data.market, asOfTime(now, data.quoteTime), { rule: chosenRule(), exit: chosenExit(), costPct: costFor(data.market) });
  return { analysis: unlessLate(analysis, data.five.at(-1)?.close ?? NaN), state: freshness(data.five, data.market, now) };
}

/** Entry, stop and both targets, worded the same on every page. */
export const levels = (p: Plan) => h('dl', { class: 'levels' },
  h('dt', {}, p.side === 'short' ? 'Sell near' : 'Buy near'), h('dd', {}, price(p.entry)),
  h('dt', {}, 'Stop loss'), h('dd', { class: 'down' }, price(p.stop)),
  ...(p.half ? [h('dt', {}, 'Target 1: close half, stop to entry'), h('dd', { class: 'up' }, price(p.target1))] : []),
  h('dt', {}, 'Final target (1:3)'), h('dd', { class: 'up' }, price(p.target2)),
);

/** The checks in order, each passed or not. */
export const checklist = (a: Analysis) => h('ol', { class: 'checklist' }, steps(a).map((s) => h('li', { class: s.ok ? 'ok' : '' },
  h('b', { class: s.ok ? 'up' : 'muted' }, s.ok ? '✓' : '–'), h('span', {}, h('b', {}, `${s.label}: `), s.detail))));

/** How much to trade, what it can lose, and how to split it. */
export function quantityText(market: MarketId, { qty, cost, risk }: ReturnType<typeof sizePosition>, split = false): string {
  const { currency } = MARKETS[market];
  if (!qty) return 'This capital and risk are too small for one share. Do not take the trade.';
  const half = halfOf(qty, lotStep(market));
  return `Quantity ${qty}. Position ${currency}${price(cost)}. Loss if the stop is hit: ${currency}${price(risk)} plus costs.${!split ? '' : half ? ` Close ${half} at target 1.` : ' One share cannot be split, so at target 1 only move the stop to entry.'}`;
}

/** `onPaper` returns a message explaining what happened. `onView` opens the chart on a timeframe. */
export function renderPlan(data: SymbolData, a: Analysis, state: Freshness, onPaper: (qty: number) => Promise<string>, onPrompt: (out: HTMLElement) => void, onAiPlan: (button: HTMLButtonElement, out: HTMLElement) => void, onView: (tf: number) => void) {
  const { currency } = MARKETS[data.market];
  const capital = h('input', { type: 'number', min: 0, step: 1000, value: String(capitalFor(data.market)) });
  const riskPct = h('input', { type: 'number', min: 0.1, max: 2, step: 0.1, value: String(savedRisk()) });
  const size = h('p', { 'aria-live': 'polite' });
  let qty = 0;
  const resize = () => {
    localStorage.setItem(`capital:${data.market}`, capital.value);
    localStorage.setItem('risk', riskPct.value);
    if (!a.plan) return;
    // Never size a trade above 2% risk, whatever was typed.
    const s = sizePosition(Number(capital.value), Math.min(2, Number(riskPct.value)), a.plan.entry, a.plan.stop, lotStep(data.market));
    qty = s.qty;
    size.textContent = quantityText(data.market, s, a.plan.half);
  };
  capital.addEventListener('input', resize);
  riskPct.addEventListener('input', resize);
  resize();

  const lastBar = data.five.at(-1)?.time ?? 0;
  const live = state === 'live';
  const p = a.plan;
  const said = h('p', { 'aria-live': 'polite' });
  const paper = h('button', { type: 'button', class: 'primary', disabled: !live }, icon(NotebookPen), 'Practice this trade');
  paper.addEventListener('click', async () => {
    if (!qty) return void (said.textContent = 'The quantity is zero, so there is nothing to practise.');
    paper.disabled = true;
    said.textContent = await onPaper(qty).finally(() => (paper.disabled = false));
  });

  const side = a.side ?? 'wait';
  // The guard: a rule that has not earned anything on this stock must not look like advice.
  const record = p && live ? backtest(data, data.market, costFor(data.market), { rule: chosenRule(), exit: chosenExit() }) : null;
  const unproven = !record ? '' : record.trades.length < 10 ? `Only ${record.trades.length} past trades on this stock: far too few to trust.`
    : record.totalPct <= 0 ? `This rule LOST ${Math.abs(record.totalPct).toFixed(1)}% on this stock over the last ${record.trades.length} trades. Do not follow it with money.` : '';
  const prompted = h('div', { 'aria-live': 'polite' });
  const short = p?.side === 'short';
  const pattern = candlePattern(closedOnly(buildFrames(data, data.market)[15], 15, data.market, asOfTime(Math.floor(Date.now() / 1000), data.quoteTime)));
  const aiOut = h('div', { class: 'ai-out', 'aria-live': 'polite' });
  const headline = !live ? NOT_LIVE[state as 'closed' | 'stale'] : !p && !a.reversal && a.bias.state === 'sideways' ? 'Sideways: no entry' : VERDICT[side];
  const advice = !live ? 'Nothing to do now. Look again when the market is open.'
    : !p || a.reversal ? a.reason
    : `${RULES[a.rule!].name} on 15m, going with the 4h and 1h trend ${short ? 'down' : 'up'}.`;
  const view = (label: string, tf: number) => h('button', { type: 'button', onclick: () => onView(tf) }, label);

  $('plan').replaceChildren(
    h('div', { class: `verdict ${live && !unproven ? side : ''}` }, confluence(data.symbol, a.frames, live && !unproven ? a.side : null), h('h2', {}, headline), h('p', {}, advice)),
    h('h3', {}, a.reversal ? 'The reversal, step by step' : 'Look higher, enter lower'),
    checklist(a),
    h('div', { class: 'views' }, view('See 4h', 240), view('See 1h', 60), view('Entry on 15m', 15)),
    ...(!p && a.waiting.length ? [h('h3', {}, live ? 'What to wait for' : 'Levels to watch'), h('ul', {}, a.waiting.map((w) => h('li', {}, w.text)))] : []),
    ...(unproven ? [h('p', { class: 'notice' }, unproven)]
      : record ? [h('p', { class: 'muted' }, `Past test on this stock: ${signed(record.totalPct, '%')} over ${record.trades.length} trades. Past results do not promise anything.`)] : []),
    ...(p && live
      ? [
          levels(p),
          size,
          paper,
          said,
          h('p', { class: 'muted' }, 'Practice only: no order is placed anywhere.'),
          h('details', {}, h('summary', {}, 'Change amount and risk'),
            h('div', { class: 'fields' }, h('label', {}, `Capital (${currency})`, capital), h('label', {}, 'Risk per trade (%)', riskPct))),
          h('details', {}, h('summary', {}, 'When to enter and exit'),
            h('ul', {},
              h('li', {}, 'Enter when the next 15m candle opens after the signal.'),
              h('li', {}, 'Skip it if price has already moved half the risk or more in your favour.'),
              h('li', {}, 'Stop hit: leave at once. Never move the stop further away.'),
              ...EXITS[chosenExit()].steps.map((line) => h('li', {}, line)),
              h('li', {}, 'Neither hit: close before the market closes. No overnight holding.'),
            ),
            h('p', { class: 'muted' }, `Exit plan: ${EXITS[chosenExit()].name}. Change it in Settings.`),
            ...(data.market === 'IN' && short ? [h('p', {}, 'In India a short in the cash market must be squared off the same day.')] : [])),
        ]
      : []),
    ...(pattern ? [h('p', {}, h('b', {}, 'Last 15m candle: '), pattern)] : []),
    h('details', {}, h('summary', {}, 'Why this answer'),
      h('p', {}, a.reason),
      ...(!live && p ? [h('p', { class: 'muted' }, `Last read was "${VERDICT[side]}". Study only, do not act on these:`), levels(p)] : []),
      h('dl', { class: 'levels' }, h('dt', {}, 'Resistance'), h('dd', {}, price(a.resistance)), h('dt', {}, 'Support'), h('dd', {}, price(a.support))),
      a.frames.map((f) => h('div', { class: 'row' }, h('span', {}, f.label), h('b', { class: tone(f.reading?.score ?? 0) }, f.reading ? String(Math.round(f.reading.score)) : 'no data'))),
    ),
    h('button', { type: 'button', onclick: (e: Event) => onAiPlan(e.currentTarget as HTMLButtonElement, aiOut) }, icon(Sparkles), 'Ask AI to make a plan'),
    aiOut,
    h('button', { type: 'button', onclick: () => onPrompt(prompted) }, 'Copy AI prompt for a plan'),
    prompted,
    h('p', {}, h('a', { href: tradingViewUrl(data.symbol), target: '_blank', rel: 'noreferrer' }, 'Open on TradingView')),
    h('p', { class: 'muted' }, `Signals lose often; this is not investment advice. Last price ${when(lastBar, data.market)}.`),
  );
}

let chosen = 'My list';

/** Kept between redraws, so opening a result does not throw away a finished scan. */
let onlyCalls = false;
/** Updates the prices of the list on screen without redrawing it. */
export let refreshWatchPrices = () => {};
/** Checks the signals of the user's own list again. */
export let refreshWatchCalls = () => {};
const lastCalls = new Map<string, { text: string; cls: string; title: string }>();

/** A few at a time, so a long list does not hold up the chart. */
async function inTurn<T>(items: T[], lanes: number, work: (item: T) => Promise<unknown>) {
  const left = [...items];
  await Promise.all(Array.from({ length: lanes }, async () => { while (left.length) await work(left.shift()!); }));
}

export function renderWatchlist(market: MarketId, source: string, symbols: string[], open: (s: string) => void, change: (list: string[]) => void, current: string) {
  const lists: Record<string, readonly string[]> = { 'My list': symbols, ...LISTS[market] };
  if (!lists[chosen]) chosen = 'My list';
  const shown = lists[chosen];
  const own = chosen === 'My list';
  const rows = shown.map((symbol) => {
    const last = h('span', {}, '…');
    const move = h('span', {});
    const call = h('span', { class: 'chip' });
    const seen = lastCalls.get(`${source}:${chosenRule()}:${symbol}`);
    if (seen) {
      call.textContent = seen.text;
      call.className = seen.cls;
      call.title = seen.title;
    }
    const box = h('input', { type: 'checkbox', 'aria-label': `Select ${shortName(symbol)}`, onchange: () => drawBulk() });
    const row = h('div', { class: `watch-row ${symbol === current ? 'on' : ''}` },
      h('label', { class: 'pick' }, box),
      h('button', { type: 'button', class: 'name', onclick: () => open(symbol) }, h('b', {}, shortName(symbol)), call),
      h('span', { class: 'nums' }, last, move),
      own
        ? h('button', { type: 'button', class: 'icon', 'aria-label': `Remove ${symbol}`, onclick: () => change(symbols.filter((s) => s !== symbol)) }, icon(Trash2))
        : h('button', { type: 'button', class: 'icon', 'aria-label': `Add ${symbol} to my list`, disabled: symbols.includes(symbol), onclick: () => change([...symbols, symbol]) }, icon(Plus)),
    );
    let moved = 0;
    const price_ = (value: number, pct: number) => {
      moved = pct;
      last.textContent = price(value);
      move.textContent = signed(pct, '%');
      move.className = tone(pct);
      row.style.setProperty('--heat', `color-mix(in srgb, var(--${pct >= 0 ? 'up' : 'down'}) ${Math.round(Math.min(Math.abs(pct), 3) * 5)}%, transparent)`);
    };
    const signal = (again = false) => Promise.resolve((!again && recentCandles(symbol, source)) || getCandles(symbol, source)).then((d) => {
      const day = analyzeDayChange(d);
      price_(day.last, day.pct);
      const { analysis, state } = read(d);
      const { side, bias, reversal } = analysis;
      const before = call.textContent;
      call.textContent = side ? (side === 'long' ? 'Buy' : 'Sell') : reversal ? (analysis.waiting.length ? 'Turning?' : 'Wait') : bias.side ? `Wait ${bias.side === 'long' ? '▲' : '▼'}` : bias.state === 'sideways' ? 'Sideways' : 'Wait';
      call.className = `chip ${state !== 'live' ? 'muted' : analysis.side === 'long' ? 'up' : analysis.side === 'short' ? 'down' : 'muted'}`;
      if (before && before !== call.textContent && state === 'live') note(`${shortName(symbol)} changed from ${before} to ${call.textContent}`, side ? (side === 'long' ? 'up' : 'down') : '');
      call.title = state === 'live' ? analysis.reason : `${NOT_LIVE[state]}: last read, not actionable.`;
      lastCalls.set(`${source}:${chosenRule()}:${symbol}`, { text: call.textContent, cls: call.className, title: call.title });
    }).catch(() => (last.textContent = 'n/a'));
    return { symbol, row, box, price: price_, signal, last, moved: () => moved };
  });

  if (own) void inTurn(rows, 4, (r) => r.signal().then(() => { filter(); arrange(); }));
  else if (source !== 'demo') {
    getQuotes(shown).then((quotes) => {
      for (const r of rows) {
        const q = quotes[r.symbol];
        if (q) r.price(q.last, q.pct);
        else r.last.textContent = 'n/a';
      }
      arrange();
    }).catch(() => rows.forEach((r) => (r.last.textContent = 'n/a')));
  }

  // Only the user's own list: a ready-made one can hold hundreds.
  refreshWatchCalls = () => { if (own) void inTurn(rows.slice(0, 25), 2, (r) => r.signal(true).then(filter)); };

  refreshWatchPrices = () => void getQuotes(shown).then((quotes) => {
    for (const r of rows) {
      const q = quotes[r.symbol];
      if (q) r.price(q.last, q.pct);
    }
  }).catch(() => {});

  const pick = h('select', { 'aria-label': 'Which list' }, Object.keys(lists).map((name) => h('option', { value: name, selected: name === chosen }, `${name} (${lists[name].length})`)));
  pick.addEventListener('change', () => { chosen = pick.value; renderWatchlist(market, source, symbols, open, change, current); });
  const sort = h('select', { 'aria-label': 'Sort the list' }, Object.entries({ list: 'In list order', up: 'Biggest rise first', down: 'Biggest fall first', name: 'A to Z' }).map(([id, name]) => h('option', { value: id, selected: id === sorted }, name)));
  sort.addEventListener('change', () => { sorted = sort.value; arrange(); });
  const arrange = () => {
    const by: Record<string, (a: (typeof rows)[number], b: (typeof rows)[number]) => number> = { up: (a, b) => b.moved() - a.moved(), down: (a, b) => a.moved() - b.moved(), name: (a, b) => shortName(a.symbol).localeCompare(shortName(b.symbol)) };
    const order = by[sorted] ? [...rows].sort(by[sorted]) : rows;
    const now = [...$('watch').querySelectorAll('.watch-row')];
    // Moving a row takes the keyboard off it, so they move only when the order really changed.
    if (now.length === order.length && order.some((r, i) => r.row !== now[i])) none.after(...order.map((r) => r.row));
  };
  const only = h('input', { type: 'checkbox', checked: onlyCalls });
  const none = h('p', { class: 'muted', role: 'status' });
  const filter = () => {
    const calls = rows.map((r) => r.row.querySelector('.chip')!.textContent!);
    rows.forEach((r, i) => (r.row.hidden = only.checked && !/Buy|Sell/.test(calls[i])));
    none.hidden = !only.checked || rows.some((r) => !r.row.hidden);
    none.textContent = calls.every((c) => !c) ? 'This list has not been checked yet. Press "Find Buy / Sell in this list".'
      : calls.some((c) => !c) ? 'Still checking this list…' : 'No Buy or Sell in this list right now. That is normal: most of the time the answer is to wait.';
  };
  only.addEventListener('change', () => { onlyCalls = only.checked; filter(); drawBulk(); });

  // Ticking several at once: remove them from my list, or add them to it.
  const all = h('input', { type: 'checkbox' });
  const allText = h('span', {});
  const act = h('button', { type: 'button', class: 'primary' });
  const bulk = h('div', { class: 'bulk' }, h('label', { class: 'check' }, all, allText), act);
  const seen = () => rows.filter((r) => !r.row.hidden);
  const ticked = () => seen().filter((r) => r.box.checked).map((r) => r.symbol);
  const drawBulk = () => {
    const picked = ticked();
    all.checked = !!picked.length && picked.length === seen().length;
    all.indeterminate = !!picked.length && !all.checked;
    allText.textContent = picked.length ? `${picked.length} selected` : `Select all ${seen().length}`;
    act.replaceChildren(icon(own ? Trash2 : Plus), own ? 'Remove' : 'Add to my list');
    act.disabled = !picked.length;
  };
  all.addEventListener('change', () => { seen().forEach((r) => (r.box.checked = all.checked)); drawBulk(); });
  act.addEventListener('click', () => {
    const picked = ticked();
    const fresh = picked.filter((s) => !symbols.includes(s));
    selecting = false;
    change(own ? symbols.filter((s) => !picked.includes(s)) : [...symbols, ...fresh]);
    toast(own ? `Removed ${picked.length} from your list.` : fresh.length ? `Added ${fresh.length} to your list.` : 'They are all in your list already.', own || fresh.length ? () => change(symbols) : undefined);
  });
  const choose = h('button', { type: 'button', onclick: () => { selecting = !selecting; show(); } });
  const show = () => {
    $('watch').classList.toggle('selecting', selecting);
    bulk.hidden = !selecting;
    choose.replaceChildren(icon(selecting ? X : ListChecks), selecting ? 'Done' : 'Select several');
    if (!selecting) rows.forEach((r) => (r.box.checked = false));
    drawBulk();
  };
  filter();
  const scan = h('button', { type: 'button' }, 'Find Buy / Sell in this list');
  scan.addEventListener('click', async () => {
    scan.disabled = true;
    // A few at a time, so the data provider does not block us.
    for (let i = 0; i < rows.length && scan.isConnected; i += 3) {
      scan.textContent = `Checking ${Math.min(i + 3, rows.length)} of ${rows.length}…`;
      await Promise.all(rows.slice(i, i + 3).map((r) => r.signal()));
    }
    filter();
    scan.textContent = 'Check this list again';
    scan.disabled = false;
  });

  $('watch').replaceChildren(
    h('h3', {}, `Stocks: ${MARKETS[market].label}`),
    pick, sort,
    own ? '' : scan,
    h('label', { class: 'check' }, only, 'Show only Buy / Sell'),
    rows.length ? choose : '', bulk,
    none,
    ...rows.map((r) => r.row),
    !own || symbols.includes(current) ? '' : h('button', { type: 'button', onclick: () => change([...symbols, current]) }, icon(Plus), `Add ${shortName(current)}`),
  );
  show();
  arrange();
}

let sorted = 'list';
/** Whether the stock list is showing its tick boxes. */
let selecting = false;

/** Last price and change: the provider's own figures, or from the candles when it gives none. */
export function analyzeDayChange(d: SymbolData) {
  if (d.quote) return { ...d.quote, diff: d.quote.last - d.quote.last / (1 + d.quote.pct / 100) };
  const last = d.five.at(-1)?.close ?? NaN;
  const day = (t: number) => Math.floor((t + tzOffset(t, d.market)) / 86400);
  const today = day(d.five.at(-1)?.time ?? 0);
  const prev = d.hour.findLast((b) => day(b.time) < today)?.close ?? last;
  return { last, diff: last - prev, pct: (last / prev - 1) * 100 };
}


