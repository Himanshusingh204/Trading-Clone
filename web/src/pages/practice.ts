import { Trash2 } from 'lucide';
import { MISTAKES, habits, journalCsv, journalStats, positionOf, settle, type Mistake, type PaperTrade, type Settled } from '../../../shared/journal.ts';
import { LIMITS, refusal, standing } from '../../../shared/risk.ts';
import { makeBackup, readBackup } from '../../../shared/backup.ts';
import { localClock, lotStep } from '../../../shared/markets.ts';
import { shortName } from '../../../shared/symbols.ts';
import { halfOf } from '../../../shared/planner.ts';
import { asOfTime } from '../../../shared/freshness.ts';
import type { Plan } from '../../../shared/strategy.ts';
import type { SymbolData } from '../../../shared/types.ts';
import { getCandles } from '../data/api.ts';
import { $, download, h, icon } from '../ui/dom.ts';
import { longTest } from './long-test.ts';
import { price, signed, tone, when } from '../ui/format.ts';
import { capitalFor, costFor, market } from '../data/state.ts';
import { toast } from '../ui/toast.ts';

const KEY = 'journal';
const load = (): PaperTrade[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
};
const save = (trades: PaperTrade[]) => localStorage.setItem(KEY, JSON.stringify(trades));

/** Opens a practice trade unless a risk limit says no. Returns what to tell the user. */
export async function addPaperTrade(data: SymbolData, plan: Plan, qty: number): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const settled = await settleAll();
  // Read again after waiting for prices: a second click may have added a trade meanwhile.
  const trades = load();
  const known = trades.map((t): Settled => settled.find((x) => x.id === t.id) ?? { ...t, status: 'pending' });
  const stopDist = Math.abs(plan.entry - plan.stop);
  const riskPct = (qty * stopDist * 100) / capitalFor(data.market);
  const no = refusal(known.map(positionOf), { symbol: data.symbol, market: data.market, side: plan.side, riskPct }, now);
  if (no) return `Not added. ${no}`;
  trades.push({
    id: `${data.symbol}-${now}`, symbol: data.symbol, market: data.market, source: data.source, side: plan.side,
    openedAt: now, plannedEntry: plan.entry, stopDist, rr: Math.abs(plan.target2 - plan.entry) / stopDist, qty, riskPct,
    // One share cannot be halved: then target 1 only moves the stop.
    first: plan.half ? { at: Math.abs(plan.target1 - plan.entry) / stopDist, size: halfOf(qty, lotStep(data.market)) / qty } : undefined,
    costPct: costFor(data.market),
  });
  save(trades);
  countTrades();
  return 'Added to Practice. It fills at the next 5m open.';
}

/** Recompute running trades from fresh candles and remember the ones that have closed. */
export async function settleAll(): Promise<Settled[]> {
  const settled = await Promise.all(load().map(async (trade): Promise<Settled> => {
    if (trade.result) return { ...trade, ...trade.result };
    try {
      const data = await getCandles(trade.symbol, trade.source ?? 'yahoo');
      return settle(trade, data.five, asOfTime(Math.floor(Date.now() / 1000), data.quoteTime));
    } catch {
      return { ...trade, status: 'pending' };
    }
  }));
  // Re-read before saving: a trade may have been added or deleted while prices were loading.
  save(load().map((t) => {
    const s = settled.find((x) => x.id === t.id);
    if (s?.status !== 'closed') return t;
    const { status, entry, exit, exitTime, pct, r, reason } = s;
    return { ...t, result: { status, entry, exit, exitTime, pct, r, reason } };
  }));
  return settled;
}

const seen = new Map<string, string>();

/** Follows the running trades from any page, says when one fills or ends, and keeps the number on the Practice button. */
export async function watchTrades() {
  const waiting = new Set(load().filter((t) => !t.result).map((t) => t.id));
  const trades = waiting.size ? await settleAll() : [];
  for (const t of trades) {
    const before = seen.get(t.id) ?? (waiting.has(t.id) ? 'pending' : 'closed');
    seen.set(t.id, t.status);
    if (before === t.status) continue;
    const name = `${t.side === 'long' ? 'Buy' : 'Sell'} ${shortName(t.symbol)}`;
    if (t.status === 'open') toast(`Practice: ${name} filled at ${price(t.entry!)}.`);
    else if (t.entry !== undefined) toast(`Practice: ${name} closed, ${signed(t.r!, 'R')} (${t.reason}). Did you follow the plan?`);
  }
  countTrades();
}

function countTrades() {
  const open = load().filter((t) => !t.result).length;
  for (const b of document.querySelectorAll<HTMLElement>('.nav [data-view=journal], .dock [data-view=journal]')) {
    b.toggleAttribute('data-count', open > 0);
    if (open) b.dataset.count = String(open);
    b.title = open ? `${open} practice ${open === 1 ? 'trade' : 'trades'} running` : '';
  }
}

/** Browser storage can be wiped, so the journal, lists and drawings can be saved to a file. */
function backupBox() {
  const said = h('p', { class: 'muted', 'aria-live': 'polite' });
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
  file.addEventListener('change', async () => {
    const picked = file.files?.[0];
    if (!picked) return;
    try {
      const entries = readBackup(await picked.text());
      if (!confirm('Replace the journal, lists and drawings in this browser with the ones in this file?')) return;
      for (const [k, v] of entries) localStorage.setItem(k, v);
      location.reload();
    } catch (error) {
      said.textContent = (error as Error).message;
    }
  });
  return h('details', {}, h('summary', {}, 'Back up or restore'),
    h('p', { class: 'muted' }, 'Saves your journal, lists, drawings, alerts and settings. Also the way to move them to your phone.'),
    h('button', { type: 'button', onclick: () => download(makeBackup(Object.entries(localStorage)), 'sangam-backup.json', 'application/json') }, 'Save backup file'),
    h('button', { type: 'button', onclick: () => file.click() }, 'Restore from a file'),
    file, said);
}

const stat = (label: string, value: string, cls = '') => h('div', {}, h('small', {}, label), h('b', { class: cls }, value));

/** How close each risk limit is. */
function limits(trades: Settled[]) {
  const now = standing(trades.map(positionOf), market(), Math.floor(Date.now() / 1000));
  const cell = (label: string, used: number, limit: number, text: string) => {
    const share = Math.max(0, Math.min(1, used / limit));
    return h('div', { class: share >= 1 ? 'full' : '' }, h('small', {}, label), h('b', {}, text),
      h('div', { class: 'meter', 'aria-hidden': 'true' }, h('i', { style: `width:${share * 100}%` })));
  };
  const down = (r: number) => (r < 0 ? `${Math.abs(r).toFixed(1)}R` : 'None');
  return h('section', { class: 'block', 'aria-label': 'Your limits' },
    h('h2', {}, 'Your limits'),
    h('p', { class: 'muted' }, 'When one is used up, the app refuses new practice trades. That is the habit to build before any real money.'),
    h('div', { class: 'limits' },
      cell(`Open trades, ${LIMITS.trades} at most`, now.open.length, LIMITS.trades, String(now.open.length)),
      cell(`Capital at risk, ${LIMITS.openRisk}% at most`, now.openRisk, LIMITS.openRisk, `${now.openRisk.toFixed(1)}%`),
      cell(`Lost today, stop at ${-LIMITS.day}R`, now.day, LIMITS.day, down(now.day)),
      cell(`Lost this week, stop at ${-LIMITS.week}R`, now.week, LIMITS.week, down(now.week))));
}

/** The weekend look back: this week, how often the plan was followed, and what each mistake cost. */
function review(trades: Settled[]) {
  const now = Math.floor(Date.now() / 1000);
  const week = (t: number) => Math.floor((localClock(t, market()).day + 3) / 7);
  const recent = journalStats(trades.filter((t) => t.exitTime && week(t.exitTime) === week(now)));
  const { toReview, reviewed, followed, mistakes } = habits(trades);
  return h('section', { class: 'block', 'aria-label': 'Review' },
    h('h2', {}, 'Look back'),
    h('p', {}, recent.closed ? `This week: ${recent.closed} closed, ` : 'No trade closed this week.', recent.closed ? h('b', { class: tone(recent.totalR) }, signed(recent.totalR, 'R')) : ''),
    h('p', {}, reviewed ? `You followed the plan in ${followed} of ${reviewed} reviewed trades. The goal is 90 of 100.` : 'After a trade closes, say whether you followed the plan. That matters more than whether it won.'),
    toReview ? h('p', {}, h('b', {}, `${toReview} closed ${toReview === 1 ? 'trade needs' : 'trades need'} your answer.`)) : '',
    mistakes.length ? h('ul', {}, mistakes.map((m) => h('li', {}, `${MISTAKES[m.id]}: ${m.count === 1 ? 'once' : `${m.count} times`}, `, h('b', { class: tone(m.r) }, signed(m.r, 'R'))))) : '');
}

const change = (id: string, next: Partial<PaperTrade>) => {
  save(load().map((t) => (t.id === id ? { ...t, ...next } : t)));
  void renderJournal();
};

/** "Did I follow the plan?", asked once a trade is over. */
function followedBox(t: Settled) {
  if (t.status !== 'closed' || t.entry === undefined) return '';
  const answer = (label: string, value: boolean) => h('button', { type: 'button', 'aria-pressed': String(t.followed === value), onclick: () => change(t.id, { followed: value, mistake: value ? undefined : t.mistake ?? 'other' }) }, label);
  const why = h('select', { 'aria-label': 'What went wrong' }, Object.entries(MISTAKES).map(([id, name]) => h('option', { value: id, selected: id === t.mistake }, name)));
  why.addEventListener('change', () => change(t.id, { mistake: why.value as Mistake }));
  return h('div', { class: 'followed' }, h('span', {}, 'Did you follow the plan?'), h('div', { class: 'seg', role: 'group', 'aria-label': 'Did you follow the plan?' }, answer('Yes', true), answer('No', false)), t.followed === false ? why : '');
}

function tradeCard(t: Settled) {
  const name = shortName(t.symbol);
  const text = t.status === 'pending' ? 'Waiting for the next 5m candle.'
    : t.entry === undefined ? (t.reason === 'expired' ? 'Result unknown: price history no longer reaches back to this trade.' : 'Never filled: placed too close to the market close.')
    : `In at ${price(t.entry)}, ${t.status === 'open' ? 'now' : 'out at'} ${price(t.exit!)}${t.status === 'open' ? '' : ` (${t.reason})`}.`;
  return h('article', { class: 'trade' },
    h('div', { class: 'row' },
      h('b', {}, `${t.side === 'long' ? 'Buy' : 'Sell'} ${t.qty} ${name}`),
      h('b', { class: tone(t.r ?? 0) }, t.r === undefined ? '' : signed(t.r, 'R')),
      h('button', {
        type: 'button', class: 'icon quiet', 'aria-label': `Delete practice trade ${name}`,
        // Losing trades are the lesson, so deleting a closed one asks first.
        onclick: () => {
          if (t.status === 'closed' && !confirm('Delete this closed trade from your journal?')) return;
          save(load().filter((x) => x.id !== t.id));
          void renderJournal();
        },
      }, icon(Trash2))),
    h('p', { class: 'muted' }, `${when(t.openedAt, t.market)}${t.status === 'open' ? ', still open' : ''}. ${text}`),
    followedBox(t));
}

let test: HTMLElement | null = null;

/** `quiet` is the once-a-minute refresh, which must not pull a dropdown away from someone using it. */
export async function renderJournal(quiet = false) {
  const root = $('journal');
  if (!root.childElementCount) root.replaceChildren(h('p', { class: 'muted' }, 'Updating your practice trades…'));
  const trades = await settleAll();
  if (quiet && root.contains(document.activeElement)) return;
  countTrades();
  const stats = journalStats(trades);
  const go = (view: string, label: string, cls = '') => h('button', { type: 'button', class: cls, onclick: () => document.querySelector<HTMLElement>(`.tabs [data-view=${view}]`)!.click() }, label);
  // Kept between redraws, so its numbers do not flicker and its opened parts stay open.
  if (!test || !quiet) test = longTest();
  const first = [
    h('ol', { class: 'steps' },
      h('li', {}, h('b', {}, 'Wait for a setup. '), 'When Signal says Buy or Sell, press "Practice this trade".'),
      h('li', {}, h('b', {}, 'Or plan your own. '), 'Write entry, stop and target in the Planner and tick the four checks.'),
      h('li', {}, h('b', {}, 'Come back here. '), 'The app fills and closes it from real candles. Then you say whether you followed the plan.')),
    h('div', { class: 'actions' }, go('plan', 'See the Signal', 'primary'), go('planner', 'Open the Planner')),
  ];
  root.replaceChildren(
    limits(trades),
    h('div', { class: 'cols' },
      h('section', { class: 'block', 'aria-label': 'Your trades' },
        h('h2', {}, 'Your trades'),
        ...(trades.length ? [
          h('div', { class: 'stats' }, stat('Closed trades', `${stats.closed} of 100`), stat('Winners', stats.closed ? `${stats.winRate.toFixed(0)}%` : 'n/a'), stat('Total result', signed(stats.totalR, 'R'), tone(stats.totalR))),
          stats.closed ? h('p', {}, `Average ${signed(stats.totalR / stats.closed, 'R')} a trade, give or take ${stats.margin.toFixed(2)}R. `, Math.abs(stats.totalR / stats.closed) < stats.margin ? 'So it could still be luck, good or bad.' : '') : '',
          h('p', { class: 'muted' }, stats.closed < 100 ? 'Until you have 100, luck decides most of this result.' : 'Compare this with Past test. Even 100 good trades can be luck.'),
          ...[...trades].reverse().map(tradeCard),
          h('button', { type: 'button', onclick: () => download(journalCsv(trades), 'sangam-journal.csv') }, 'Save as CSV'),
        ] : first)),
      h('div', { class: 'blocks' }, review(trades), test, backupBox())));
}
