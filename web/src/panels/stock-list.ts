// The stock list on the left: prices, the signal of each name, sorting and bulk changes.
import { ListChecks, Plus, Trash2, X } from 'lucide';
import { MARKETS } from '../../../shared/markets.ts';
import { dayMove } from '../../../shared/stats.ts';
import { shortName } from '../../../shared/symbols.ts';
import type { MarketId } from '../../../shared/types.ts';
import { LISTS } from '../../../shared/universe.ts';
import { getCandles, recentCandles, getQuotes } from '../data/api.ts';
import { chosenRule } from '../data/state.ts';
import { note } from '../ui/activity.ts';
import { $, h, icon } from '../ui/dom.ts';
import { price, signed, tone } from '../ui/format.ts';
import { toast } from '../ui/toast.ts';
import { NOT_LIVE, read } from './signal.ts';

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
      const day = dayMove(d);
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

