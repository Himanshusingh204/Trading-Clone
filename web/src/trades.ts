// Past trades, entry to exit: the list under a back-test, and the bar above the chart while one is open.
import { ChevronLeft, ChevronRight, Download, Eye, X } from 'lucide';
import { ENDINGS, summarize, tradesCsv, type Report, type Trade } from '../../shared/backtest.ts';
import { explain } from '../../shared/explain.ts';
import { RULES, RULE_IDS } from '../../shared/smc.ts';
import { shortName } from '../../shared/symbols.ts';
import type { MarketId } from '../../shared/types.ts';
import { showTrade } from './chartview.ts';
import { $, choice, download, h, icon } from './dom.ts';
import { price, signed, tone, when } from './panels.ts';
import { current, state } from './state.ts';

/** On a phone the chart is its own screen; the app plugs in here to open it and to come back. */
export const tradeEvents = { opened: () => {}, closed: () => {} };

const word = (t: Trade) => (t.side === 'long' ? 'Buy' : 'Sell');
const ruleName = (t: Trade) => (t.rule ? RULES[t.rule].name : 'Rule');

/** Why it was taken, why the stop was there and how it ended, folded away until asked for. */
function reasons(t: Trade, open = false) {
  const { entry, stop, end } = explain(t, price);
  return h('details', { class: 'why', open },
    h('summary', {}, `Why it ${t.side === 'long' ? 'bought' : 'sold'}, and how it ended`),
    h('h4', {}, `Why it ${t.side === 'long' ? 'bought' : 'sold'}`), h('ol', {}, entry.map((line) => h('li', {}, line))),
    h('h4', {}, 'Why the stop was there'), h('p', {}, stop),
    h('h4', {}, 'How it ended'), h('p', {}, end));
}

/** Draws one trade on the 15m chart. The bar above it steps through the rest. */
export function openTrade(list: Trade[], index: number) {
  const trade = list[index];
  if (!trade || !current.data) return;
  // Stepping through trades keeps the explanation open or closed, as it was.
  const open = $('tradebar').querySelector('details')?.open;
  current.trade = trade;
  current.preview = null;
  tradeEvents.opened();
  showTrade(trade);

  const { market } = current.data;
  const step = (by: number, label: string, node: typeof X) => h('button', {
    type: 'button', class: 'icon', title: label, 'aria-label': label, disabled: !list[index + by], onclick: () => openTrade(list, index + by),
  }, icon(node));
  $('tradebar').hidden = false;
  $('tradebar').replaceChildren(
    h('b', { class: 'grow' }, `Past trade ${index + 1} of ${list.length}: ${word(trade)}, `, h('span', { class: tone(trade.r) }, signed(trade.r, 'R'))),
    step(-1, 'Earlier trade', ChevronLeft),
    step(1, 'Later trade', ChevronRight),
    h('button', { type: 'button', class: 'icon', title: 'Close', 'aria-label': 'Close this past trade', onclick: () => { closeTrade(); tradeEvents.closed(); } }, icon(X)),
    h('small', {}, `In ${when(trade.entryTime, market)} at ${price(trade.entry)}. ${trade.first ? `Half closed at ${price(trade.first.price)}. ` : ''}Out ${when(trade.exitTime, market)} at ${price(trade.exit)}. ${ENDINGS[trade.reason]}.`),
    reasons(trade, open),
  );
  // The bar first, with the chart right under it.
  $('tradebar').scrollIntoView({ block: 'start' });
}

/** Takes the trade off the chart. */
export function closeTrade() {
  if (!current.trade && $('tradebar').hidden) return;
  current.trade = null;
  $('tradebar').hidden = true;
  $('tradebar').replaceChildren();
  showTrade(null);
}

type Keep = (t: Trade) => boolean;
const ORDERS: Record<string, [name: string, compare: (a: Trade, b: Trade) => number]> = {
  new: ['Newest first', (a, b) => b.entryTime - a.entryTime],
  old: ['Oldest first', (a, b) => a.entryTime - b.entryTime],
  best: ['Best result first', (a, b) => b.r - a.r],
  worst: ['Worst result first', (a, b) => a.r - b.r],
};
const PAGE = 10;

/** Dropdowns to narrow the list. Every choice shows how many trades it has. */
function filtersFor(trades: Trade[]): { label: string; options: [id: string, name: string, keep: Keep][] }[] {
  const newest = trades.at(-1)?.exitTime ?? 0;
  const rules = RULE_IDS.map((id): [string, string, Keep] => [id, RULES[id].name, (t) => t.rule === id]);
  const last = (days: number): [string, string, Keep] => [String(days), days === 1 ? 'Last day' : `Last ${days} days`, (t) => t.entryTime > newest - days * 86400];
  const any: Keep = () => true;
  return [
    { label: 'Result', options: [['', 'Won and lost', any], ['won', 'Won', (t) => t.pct > 0], ['lost', 'Lost', (t) => t.pct <= 0]] },
    { label: 'Direction', options: [['', 'Buy and sell', any], ['long', 'Buy only', (t) => t.side === 'long'], ['short', 'Sell only', (t) => t.side === 'short']] },
    { label: 'Entry rule', options: [['', 'Any rule', any], ...rules] },
    { label: 'How it ended', options: [['', 'Any ending', any], ...(Object.keys(ENDINGS) as Trade['reason'][]).map((id): [string, string, Keep] => [id, ENDINGS[id], (t) => t.reason === id])] },
    { label: 'Period', options: [['', 'All dates', any], ...[1, 3, 7, 14, 30].map(last)] },
  ];
}

/** Every trade with its entry, stop, targets, exit and reasons. Filter it, tick some or all, and act on the ticked ones. */
export function tradeList(trades: Trade[], market: MarketId): HTMLElement {
  const picked = new Set<Trade>();
  const filters = filtersFor(trades);
  let shown = PAGE;
  let wanted = trades;

  const rows = h('div', { class: 'trades' });
  const count = h('span', { class: 'grow', role: 'status' });
  const more = h('button', { type: 'button', onclick: () => { shown += 20; draw(); } }, 'Show more');
  const narrowed = () => { shown = PAGE; draw(); };
  const picks = filters.map(({ label, options }) => choice(label, options.map(([id, name, keep]) => [id, id ? `${name} (${trades.filter(keep).length})` : name]), narrowed));
  const order = choice('Sort', Object.entries(ORDERS).map(([id, [name]]) => [id, name]), narrowed);
  const reset = h('button', { type: 'button', class: 'link', onclick: () => { for (const p of picks) p.select.value = ''; narrowed(); } }, 'Clear filters');

  const all = h('input', { type: 'checkbox' });
  all.addEventListener('change', () => {
    picked.clear();
    if (all.checked) wanted.forEach((t) => picked.add(t));
    draw();
  });
  const allText = h('span', {});
  const bulk = h('div', { class: 'bulk', role: 'status' });
  const save = (list: Trade[]) => download(
    tradesCsv(state.symbol, list, (t) => { const r = explain(t, price); return [...r.entry, r.stop, r.end].join(' '); }),
    `${shortName(state.symbol).replaceAll(' ', '-')}-trades.csv`);

  /** The ticked trades in time order, so Earlier and Later mean what they say. */
  const ticked = () => trades.filter((t) => picked.has(t));
  const drawBulk = () => {
    const list = ticked();
    all.checked = !!list.length && list.length === wanted.length;
    all.indeterminate = !!list.length && !all.checked;
    all.disabled = !wanted.length;
    allText.textContent = `Select all ${wanted.length}`;
    bulk.hidden = !list.length;
    const { winRate, avgR } = summarize([{ trades: list } as Report]);
    bulk.replaceChildren(
      h('b', {}, `${list.length} selected`),
      h('span', {}, `${winRate.toFixed(0)}% won, average `, h('b', { class: tone(avgR) }, signed(avgR, 'R')), ', total ', h('b', { class: tone(avgR) }, signed(avgR * list.length, 'R'))),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'primary', onclick: () => openTrade(list, 0) }, icon(Eye), 'See on chart'),
        h('button', { type: 'button', onclick: () => save(list) }, icon(Download), 'Save as CSV'),
        h('button', { type: 'button', onclick: () => { picked.clear(); draw(); } }, icon(X), 'Unselect')));
  };

  const line = (label: string, ...value: (Node | string)[]) => h('span', { class: 'line' }, h('small', {}, label), h('span', {}, ...value));
  const row = (t: Trade, inOrder: Trade[]) => {
    const box = h('input', { type: 'checkbox', checked: picked.has(t), 'aria-label': `Select the ${word(t)} of ${when(t.entryTime, market)}` });
    box.addEventListener('change', () => {
      if (box.checked) picked.add(t);
      else picked.delete(t);
      drawBulk();
    });
    return h('article', { class: 'trade-row' },
      h('label', { class: 'pick' }, box),
      h('button', { type: 'button', class: 'trade-open', title: 'Show on the chart', onclick: () => openTrade(inOrder, inOrder.indexOf(t)) },
        h('span', { class: 'line' }, h('b', { class: t.side === 'long' ? 'up' : 'down' }, word(t)), h('b', { class: tone(t.r) }, `${signed(t.r, 'R')} (${signed(t.pct, '%')})`)),
        line('Entry', `${when(t.entryTime, market)} at `, h('b', {}, price(t.entry))),
        t.first && line('Half closed', `${when(t.first.time, market)} at `, h('b', {}, price(t.first.price))),
        line(t.reason === 'end of data' ? 'Now' : 'Exit', `${when(t.exitTime, market)} at `, h('b', {}, price(t.exit))),
        line('Stop / target', h('b', { class: 'down' }, price(t.stop)), ' / ', h('b', { class: 'up' }, price(t.target))),
        h('small', {}, `${ruleName(t)}. ${ENDINGS[t.reason]}.`)),
      reasons(t));
  };

  const draw = () => {
    wanted = trades.filter((t) => filters.every(({ options }, i) => options.find(([id]) => id === picks[i].select.value)![2](t)));
    wanted.sort(ORDERS[order.select.value][1]);
    // A ticked trade that is filtered away would be acted on without being seen.
    for (const t of picked) if (!wanted.includes(t)) picked.delete(t);
    count.textContent = wanted.length === trades.length ? `${trades.length} trades` : `${wanted.length} of ${trades.length} trades`;
    reset.hidden = wanted.length === trades.length;
    const inOrder = [...wanted].sort((a, b) => a.entryTime - b.entryTime);
    rows.replaceChildren(...wanted.slice(0, shown).map((t) => row(t, inOrder)));
    if (!wanted.length) rows.append(h('p', { class: 'muted' }, 'No trade fits these filters. Clear one of them to see more.'));
    more.hidden = wanted.length <= shown;
    drawBulk();
  };
  const view = h('div', { class: 'ai-out trade-list' },
    h('div', { class: 'filters' }, picks.map((p) => p.field), order.field),
    h('div', { class: 'row' }, count, reset),
    h('label', { class: 'check' }, all, allText),
    bulk, rows, more,
    h('button', { type: 'button', onclick: () => save(wanted) }, icon(Download), 'Save this list as CSV'));
  draw();
  return view;
}
