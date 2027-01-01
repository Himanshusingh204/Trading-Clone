import { Trash2 } from 'lucide';
import { DAILY_STOP_R, journalCsv, journalStats, settle, stopForToday, type PaperTrade, type Settled } from '../../shared/journal.ts';
import { makeBackup, readBackup } from '../../shared/backup.ts';
import { lotStep } from '../../shared/markets.ts';
import { halfOf } from '../../shared/planner.ts';
import { asOfTime } from '../../shared/freshness.ts';
import type { Plan } from '../../shared/strategy.ts';
import type { SymbolData } from '../../shared/types.ts';
import { getCandles } from './api.ts';
import { $, download, h, icon } from './dom.ts';
import { price, signed, tone } from './panels.ts';
import { costFor } from './state.ts';

const KEY = 'journal';
const load = (): PaperTrade[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
};
const save = (trades: PaperTrade[]) => localStorage.setItem(KEY, JSON.stringify(trades));

export function addPaperTrade(data: SymbolData, plan: Plan, qty: number): string {
  const now = Math.floor(Date.now() / 1000);
  const trades = load();
  const known = trades.map((t): Settled => ({ ...t, status: 'pending', ...t.result }));
  if (stopForToday(known, data.market, now)) return `You are down ${-DAILY_STOP_R}R or more today. Stop for the day.`;
  if (trades.some((t) => t.symbol === data.symbol && !t.result)) return 'This symbol already has a paper trade running. See Practice.';
  const stopDist = Math.abs(plan.entry - plan.stop);
  trades.push({
    id: `${data.symbol}-${now}`, symbol: data.symbol, market: data.market, source: data.source, side: plan.side,
    openedAt: now, plannedEntry: plan.entry, stopDist, rr: Math.abs(plan.target2 - plan.entry) / stopDist, qty,
    // One share cannot be halved: then target 1 only moves the stop.
    first: plan.half ? { at: Math.abs(plan.target1 - plan.entry) / stopDist, size: halfOf(qty, lotStep(data.market)) / qty } : undefined,
    costPct: costFor(data.market),
  });
  save(trades);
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

export async function renderJournal() {
  const root = $('journal');
  if (!root.childElementCount) root.replaceChildren(h('p', { class: 'muted' }, 'Updating your paper trades…'));
  const trades = await settleAll();
  if (!trades.length) {
    const go = (view: string, label: string, cls = '') => h('button', { type: 'button', class: cls, onclick: () => document.querySelector<HTMLElement>(`.tabs [data-view=${view}]`)!.click() }, label);
    root.replaceChildren(
      h('div', { class: 'card' }, h('h2', {}, 'Practice first'), h('p', {}, 'Paper trades use real prices and no money. This is where you find out whether an idea works for you.')),
      h('ol', { class: 'steps' },
        h('li', {}, h('b', {}, 'Wait for a setup. '), 'When Signal says Buy or Sell, press "Practice this trade".'),
        h('li', {}, h('b', {}, 'Or plan your own. '), 'Write entry, stop and target in the Planner and tick the four checks.'),
        h('li', {}, h('b', {}, 'Come back here. '), 'The app fills it and closes it from real candles, using the exit plan that was chosen in Settings when you added it.'),
        h('li', {}, h('b', {}, 'After 100 trades '), 'compare your result with the Past test. Fewer than that is mostly luck.'),
      ),
      go('plan', 'See the Signal', 'primary'),
      go('planner', 'Open the Planner'),
      backupBox(),
    );
    return;
  }
  const stats = journalStats(trades);
  const stat = (label: string, value: string, cls = '') => h('div', {}, h('small', {}, label), h('b', { class: cls }, value));
  root.replaceChildren(
    h('div', { class: 'stats' },
      stat('Closed trades', String(stats.closed)),
      stat('Winners', `${stats.winRate.toFixed(0)}%`),
      stat('Total result', signed(stats.totalR, 'R'), tone(stats.totalR)),
    ),
    h('p', { class: 'muted' }, stats.closed < 30 ? `${30 - stats.closed} more closed trades before these numbers mean much.` : 'Compare this with Past test.'),
    h('button', { type: 'button', onclick: () => download(journalCsv(trades), 'sangam-journal.csv') }, 'Export CSV'),
    backupBox(),
    ...[...trades].reverse().map((t) => h('div', { class: 'trade' },
      h('div', { class: 'row' },
        h('b', {}, `${t.side === 'long' ? 'Buy' : 'Sell'} ${t.qty} ${t.symbol.replace(/\.NS$/, '')}`),
        h('button', {
          type: 'button', class: 'icon', 'aria-label': `Delete paper trade ${t.symbol}`,
          // Losing trades are the lesson, so deleting a closed one asks first.
          onclick: () => {
            if (t.status === 'closed' && !confirm('Delete this closed trade from your journal?')) return;
            save(load().filter((x) => x.id !== t.id));
            void renderJournal();
          },
        }, icon(Trash2)),
      ),
      h('p', { class: 'muted' }, new Date(t.openedAt * 1000).toLocaleString()),
      t.status === 'pending'
        ? h('p', {}, 'Waiting for the next 5m candle.')
        : t.entry === undefined
          ? h('p', {}, t.reason === 'expired' ? 'Result unknown: price history no longer reaches back to this trade.' : 'Never filled: placed too close to the market close.')
          : h('p', {}, `In ${price(t.entry)}, ${t.status === 'open' ? 'now' : 'out'} ${price(t.exit!)}. `,
              h('span', { class: tone(t.r!) }, signed(t.r!, 'R')), t.status === 'open' ? ' (open)' : ` (${t.reason})`),
    )),
  );
}
