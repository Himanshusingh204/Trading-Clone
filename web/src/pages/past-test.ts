// The Past test tab: what the same rules did on old candles, trade by trade, and why other entries were skipped.
import { Play } from 'lucide';
import { ENDINGS, longestLosingRun, summarize, type Report, type Trade } from '../../../shared/backtest.ts';
import { EXITS, EXIT_IDS, backtest, type ExitId, type SignalReport } from '../../../shared/signal.ts';
import { RULES, RULE_IDS } from '../../../shared/smc.ts';
import { compare } from '../../../shared/strategies.ts';
import { shortName } from '../../../shared/symbols.ts';
import { LISTS } from '../../../shared/universe.ts';
import type { SymbolData } from '../../../shared/types.ts';
import { getCandles } from '../data/api.ts';
import { equityChart } from '../chart/price-chart.ts';
import { $, choice, h, icon } from '../ui/dom.ts';
import { signed, tone, when } from '../ui/format.ts';
import { ruleOptions } from '../panels/rule-options.ts';
import { chosenExit, chosenRule, costFor, save, state } from '../data/state.ts';
import { tradeList } from '../panels/trade-list.ts';

export interface TestActions {
  /** Another entry rule was picked here. */
  ruled: () => void;
  /** Another cost was typed, which changes the signals on every other page. */
  costed: () => void;
  open: (symbol: string) => void;
}

const stat = (label: string, value: string, cls = '') => h('div', {}, h('small', {}, label), h('b', { class: cls }, value));
const table = (heads: string[], rows: (Node | string)[][]) => h('table', {},
  h('thead', {}, h('tr', {}, heads.map((t) => h('th', {}, t)))),
  h('tbody', {}, rows.map((cells) => h('tr', {}, cells.map((c) => h('td', {}, c))))));

/** One row per group of trades: how many, how many won, and the average result. */
export function scoreTable(head: string, rows: { name: string; trades: Trade[] }[]) {
  return table([head, 'Trades', 'Winners', 'Per trade'], rows.map(({ name, trades }) => {
    const { winRate, avgR } = summarize([{ trades } as Report]);
    return [name, String(trades.length), trades.length ? `${winRate.toFixed(0)}%` : 'n/a', trades.length ? h('span', { class: tone(avgR) }, signed(avgR, 'R')) : 'n/a'];
  }));
}

/** The same entries closed in both ways, side by side. */
function exitTable(reports: Record<ExitId, Report[]>) {
  const made = scoreTable('Exit plan', EXIT_IDS.map((id) => ({ name: EXITS[id].name + (id === chosenExit() ? ' (in use)' : ''), trades: reports[id].flatMap((r) => r.trades) })));
  made.classList.add('exits');
  return made;
}

/** The same trades split by direction, by rule and by how they ended. Empty groups are left out. */
function breakdown(trades: Trade[]) {
  const groups = (list: [string, (t: Trade) => boolean][]) => list.map(([name, keep]) => ({ name, trades: trades.filter(keep) })).filter((g) => g.trades.length);
  return [
    scoreTable('Direction and rule', groups([
      ['Buy', (t) => t.side === 'long'], ['Sell', (t) => t.side === 'short'],
      ...RULE_IDS.map((id): [string, (t: Trade) => boolean] => [RULES[id].name, (t) => t.rule === id]),
    ])),
    scoreTable('How it ended', groups((Object.keys(ENDINGS) as Trade['reason'][]).map((reason) => [ENDINGS[reason], (t) => t.reason === reason]))),
  ];
}

/** Few trades is normal with strict checks, so say what stopped the others. */
function skippedTable(reports: SignalReport[]) {
  const sum = (of: (r: SignalReport) => number) => reports.reduce((n, r) => n + of(r), 0);
  const rows: [string, number][] = [
    ['Market was sideways', sum((r) => r.skipped.sideways)],
    ['4h and 1h did not point the same way', sum((r) => r.skipped.mixed)],
    ['Entry was against the trend', sum((r) => r.skipped.against)],
    ['Stop too close, fees would eat the trade', sum((r) => r.skipped.fees)],
    ['Not enough history yet', sum((r) => r.skipped.history)],
    ['A trade was already open, or the day was ending', sum((r) => r.busy)],
  ];
  const taken = sum((r) => r.trades.length);
  const found = taken + rows.reduce((n, [, count]) => n + count, 0);
  return h('details', { class: 'skipped' },
    h('summary', {}, `${found} entries found, ${taken} taken: see why`),
    table(['Why it was skipped', 'Entries'], rows.filter(([, count]) => count).map(([why, count]) => [why, String(count)])));
}

let curve: ReturnType<typeof equityChart> | null = null;
let run = () => {};

/** Called when the tab is opened, so the result is there without pressing anything. */
export function openPastTest() {
  if (!$('test').querySelector('.skipped')) run();
}

export function renderBacktest(data: SymbolData, actions: TestActions) {
  curve?.remove();
  curve = null;
  const { market } = data;
  const name = shortName(data.symbol);
  const cost = h('input', { type: 'number', min: 0, max: 2, step: 0.01, value: String(costFor(market)) });
  const costNow = () => Math.max(0, Number(cost.value) || 0);
  const test = (d: SymbolData, exit: ExitId) => backtest(d, d.market, costNow(), { rule: chosenRule(), exit });
  const rule = h('select', {}, ruleOptions());
  rule.addEventListener('change', () => { save('rule', rule.value); actions.ruled(); });

  const out = h('div', { class: 'ai-out' });
  run = () => {
    if (costNow() !== costFor(market)) {
      localStorage.setItem(`cost:${market}`, String(costNow()));
      actions.costed();
    }
    const both = { half: test(data, 'half'), full: test(data, 'full') };
    const r = both[chosenExit()];
    const { trades } = r;
    const won = trades.filter((t) => t.pct > 0).length;
    curve?.remove();
    curve = null;
    const period = h('p', { class: 'muted' }, `${when(r.from, market)} to ${when(r.to, market)}, 15m candles. Every trade closes the same day.`);
    if (!trades.length) {
      out.replaceChildren(period, h('p', {}, h('b', {}, 'No entry passed every check in this period.')), skippedTable([r]));
      return;
    }
    const host = h('div', { class: 'curve' });
    out.replaceChildren(
      period,
      h('p', {}, h('b', {}, `${trades.length} trades: ${won} won, ${trades.length - won} did not. `), trades.length < 30 ? 'Fewer than 30 trades is too few to judge; test a whole list below.' : 'This is a few weeks of one symbol, so do not expect the same again.'),
      h('div', { class: 'stats' },
        stat('Average per trade', signed(r.avgR, 'R'), tone(r.avgR)),
        stat('Winners', `${r.winRate.toFixed(0)}%`),
        stat('Net return', signed(r.totalPct, '%'), tone(r.totalPct)),
        stat('Buy and hold', signed(r.buyHoldPct, '%'), tone(r.buyHoldPct)),
        stat('Worst fall', `${r.maxDrawdownPct.toFixed(2)}%`),
        stat('Most losses in a row', String(longestLosingRun(trades))),
      ),
      skippedTable([r]),
      h('h3', {}, 'Every trade, entry to exit'),
      h('p', { class: 'muted' }, 'Press a trade to see it on the chart. Open "Why" under it to read the reasons. Tick several to compare or save them.'),
      tradeList(trades, market),
      h('h3', {}, 'Both exit plans'),
      exitTable({ half: [both.half], full: [both.full] }),
      h('h3', {}, 'What worked and what did not'),
      ...breakdown(trades),
      h('h3', {}, 'Account value, starting at 100'),
      host,
    );
    curve = equityChart(host, r.equity, market);
  };
  const runButton = h('button', { class: 'primary', type: 'button', onclick: () => run() }, icon(Play), `Test on ${name}`);

  const many = h('div', { class: 'ai-out', 'aria-live': 'polite' });
  const lists: Record<string, readonly string[]> = { 'My list': state.watch[market], ...LISTS[market] };
  const which = choice('Which list', Object.keys(lists).map((key) => [key, `${key} (${lists[key].length})`]), () => {});
  const manyButton = h('button', { type: 'button' }, 'Test this list');
  manyButton.addEventListener('click', async () => {
    manyButton.disabled = true;
    const list = lists[which.select.value];
    which.select.disabled = true;
    const done: { symbol: string; report: SignalReport }[] = [];
    const both: Record<ExitId, Report[]> = { half: [], full: [] };
    const failed: string[] = [];
    // One at a time, so the data provider does not block us.
    for (const [i, symbol] of list.entries()) {
      if (!manyButton.isConnected) return;
      manyButton.textContent = `Testing ${i + 1} of ${list.length}…`;
      try {
        const d = await getCandles(symbol, state.source);
        const tested = { half: test(d, 'half'), full: test(d, 'full') };
        for (const id of EXIT_IDS) both[id].push(tested[id]);
        done.push({ symbol, report: tested[chosenExit()] });
      } catch {
        failed.push(shortName(symbol));
      }
    }
    manyButton.textContent = 'Test this list';
    manyButton.disabled = which.select.disabled = false;
    const reports = done.map((d) => d.report);
    const all = summarize(reports);
    many.replaceChildren(
      h('div', { class: 'stats' },
        stat('Winning trades', all.trades ? `${all.winRate.toFixed(0)}%` : 'n/a'),
        stat('Average per trade', signed(all.avgR, 'R'), tone(all.avgR)),
        stat('Symbols that made money', `${all.profitable} of ${all.symbols}`),
        stat('Beat buy and hold', `${all.beatHolding} of ${all.symbols}`),
      ),
      !all.trades ? h('p', {}, 'No entry passed every check on this list.')
        : h('p', { class: all.avgR > 0 ? 'muted' : 'notice' }, all.avgR > 0 ? `${all.trades} trades over a few weeks. This is still too little to trust.` : `Over ${all.trades} trades the rule lost money after costs. Do not trade real money on its signals.`),
      skippedTable(reports),
      h('h3', {}, 'Both exit plans'),
      exitTable(both),
      h('h3', {}, 'What worked and what did not'),
      ...breakdown(reports.flatMap((r) => r.trades)),
      h('h3', {}, 'Each symbol'),
      table(['Symbol', 'Trades', 'Winners', 'Result'], done.map(({ symbol, report }) => [
        h('button', { type: 'button', class: 'link', title: 'Open this symbol', onclick: () => actions.open(symbol) }, shortName(symbol)),
        String(report.trades.length),
        report.trades.length ? `${report.winRate.toFixed(0)}%` : 'n/a',
        h('span', { class: tone(report.totalPct) }, signed(report.totalPct, '%')),
      ])),
      failed.length ? h('p', { class: 'muted' }, `No data for: ${failed.join(', ')}`) : '',
    );
  });

  const compared = h('div', {});
  const compareButton = h('button', { type: 'button' }, 'Compare 4 strategies');
  compareButton.addEventListener('click', () => {
    const cell = (s: { trades: number; pct: number }) => h('span', { class: tone(s.pct) }, `${signed(s.pct, '%')} (${s.trades})`);
    compared.replaceChildren(table(['Rule', 'Earlier 70%', 'Later 30%'], compare(data, market, costNow()).map((r) => [r.name, cell(r.earlier), cell(r.later)])));
  });

  $('test').replaceChildren(
    h('section', { class: 'block' },
      h('h2', {}, data.name),
      h('div', { class: 'setup' },
        h('label', { class: 'field' }, 'Entry rule', rule),
        h('label', { class: 'field' }, 'Cost for buy and sell together (%)', cost),
        runButton),
      h('p', { class: 'muted' }, `Exit plan: ${EXITS[chosenExit()].name}. Change it in Settings. To test another stock, search for it at the top.`),
      out),
    h('section', { class: 'block' }, h('h2', {}, 'How accurate is it overall?'),
    h('p', { class: 'muted' }, 'One symbol gives too few trades to judge. This runs the same rule on a whole list. A long list takes a minute or two.'),
    h('div', { class: 'setup' }, which.field, manyButton), many),
    h('section', { class: 'block' }, h('h2', {}, 'Compare simple strategies'),
    h('p', { class: 'muted' }, 'Four textbook rules on the same candles and costs. Look at "Later": a rule that only did well earlier was probably luck.'),
    compareButton, compared),
  );
  if (['test', 'results'].includes(document.body.dataset.view!)) run();
}
