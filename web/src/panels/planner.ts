import { Trash2 } from 'lucide';
import { shortName } from '../../../shared/symbols.ts';
import { decimals, MARKETS, lotStep } from '../../../shared/markets.ts';
import { feeWarning, reviewPlan, scenarios, type PriceAlert } from '../../../shared/planner.ts';
import type { Freshness } from '../../../shared/freshness.ts';
import { FINAL_R, type Analysis } from '../../../shared/signal.ts';
import type { Plan } from '../../../shared/strategy.ts';
import type { SymbolData } from '../../../shared/types.ts';
import { $, h, icon } from '../ui/dom.ts';
import { price } from '../ui/format.ts';
import { capitalFor, chosenExit, costFor, riskPct } from '../data/state.ts';

const fixed = (v: number) => v.toFixed(decimals(v));

export type Alert = PriceAlert & { id: string; symbol: string };

interface Options {
  data: SymbolData;
  analysis: Analysis;
  live: Freshness;
  show: (plan: Plan) => void;
  practice: (plan: Plan, qty: number) => Promise<string>;
  prompt: (mine: string, out: HTMLElement) => void;
  /** Levels marked on the chart with the position tool. */
  marked?: Plan;
}

/** Build your own entry and exit, and see what it risks before doing anything. */
export function renderPlanner({ data, analysis, live, show, practice, prompt, marked }: Options) {
  const { currency } = MARKETS[data.market];
  const last = analysis.price;
  // Start from the chart's marks, then today's setup, then a stop below support.
  const base = marked ?? analysis.plan ?? analysis.waiting.find((w) => w.plan)?.plan;
  const stopGuess = base?.stop ?? (analysis.support < last ? analysis.support : last * 0.99);
  const targetGuess = base?.target2 ?? last + FINAL_R * (last - stopGuess);
  const field = (label: string, value: number | string) => {
    const input = h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: String(value) });
    return { input, row: h('label', {}, label, input) };
  };
  const entry = field('Entry price', fixed(base?.entry ?? last));
  const stop = field('Stop loss', fixed(stopGuess));
  const target = field('Target', fixed(targetGuess));
  const capital = field(`Capital (${currency})`, capitalFor(data.market));
  const risk = field('Risk per trade (%)', riskPct());
  const result = h('div', { 'aria-live': 'polite' });
  const out = h('div', { 'aria-live': 'polite' });
  const cardsNote = h('p', { class: 'muted' });
  const paperNote = h('p', { class: 'muted' });
  const sayLive = () => {
    const trend = analysis.bias.side ? '' : `${analysis.bias.reason} `;
    cardsNote.textContent = live === 'live' ? trend + 'Worked out from the last 40 fifteen-minute candles. The break itself has not been back-tested.' : 'Market is not live: these are levels to watch next session, not a trade.';
    paperNote.textContent = live === 'live' ? 'Practice fills at the next 5m open, not at your entry price.' : 'Practice opens when the market is live.';
  };
  const paper = h('button', { type: 'button', class: 'primary' }, 'Practice this plan');

  const checks = [
    'I can say in one line why I am taking this trade',
    'I will get out at the stop and will not move it further away',
    'I am fine losing the amount shown above',
    'I am not trying to win back an earlier loss',
  ].map((text) => {
    const box = h('input', { type: 'checkbox' });
    return { box, row: h('label', { class: 'check' }, box, h('span', {}, text)) };
  });

  const values = () => ({ entry: +entry.input.value, stop: +stop.input.value, target: +target.input.value, capital: +capital.input.value, riskPct: +risk.input.value, step: lotStep(data.market), costPct: costFor(data.market) });
  const asPlan = (): Plan | null => {
    const v = values();
    const { side } = reviewPlan(v);
    return side ? { side, entry: v.entry, stop: v.stop, target1: v.target, target2: v.target } : null;
  };
  const update = () => {
    const r = reviewPlan(values());
    paper.disabled = live !== 'live' || !r.qty || checks.some((c) => !c.box.checked);
    result.replaceChildren(
      ...(r.side
        ? [h('dl', { class: 'levels' },
            h('dt', {}, 'Direction'), h('dd', {}, r.side === 'long' ? 'Buy' : 'Sell'),
            h('dt', {}, 'Quantity'), h('dd', {}, String(r.qty)),
            h('dt', {}, 'If stop is hit you lose'), h('dd', { class: 'down' }, `${currency}${price(r.loss)}`),
            h('dt', {}, 'If target is hit you gain'), h('dd', { class: 'up' }, `${currency}${price(r.profit)}`),
            h('dt', {}, 'Gain for each 1 risked'), h('dd', {}, r.reward.toFixed(2)),
            h('dt', {}, 'Wins needed to break even'), h('dd', {}, `over ${Math.ceil(r.breakEven)}%`),
          )]
        : []),
      ...r.warnings.map((w) => h('p', { class: 'notice' }, w)),
    );
  };
  // One capital and one risk for the whole app: the limits in Practice are measured against them.
  capital.input.addEventListener('input', () => { if (+capital.input.value > 0) localStorage.setItem(`capital:${data.market}`, capital.input.value); });
  risk.input.addEventListener('input', () => { if (+risk.input.value > 0) localStorage.setItem('risk', risk.input.value); });
  for (const f of [entry, stop, target, capital, risk]) f.input.addEventListener('input', update);
  for (const c of checks) c.box.addEventListener('change', update);
  paper.addEventListener('click', () => {
    const plan = asPlan();
    if (plan) void practice(plan, reviewPlan(values()).qty).then((said) => out.replaceChildren(h('p', {}, said)));
  });

  const cards = h('div', { class: 'scenarios' });
  const drawCards = () => {
    const list = scenarios(analysis, +capital.input.value, +risk.input.value, lotStep(data.market), chosenExit());
    cards.replaceChildren(...list.map((s) => h('article', { class: `scenario ${s.side}` },
      h('h4', {}, s.side === 'long' ? `If price goes above ${price(s.entry)}` : `If price falls below ${price(s.entry)}`),
      h('p', {}, `${s.side === 'long' ? 'Buy' : 'Sell'} ${s.qty}, stop ${price(s.stop)}, ${s.half ? `target 1 ${price(s.target1)} (close half), ` : ''}final target ${price(s.target2)}`),
      h('p', { class: s.withTrend ? 'up' : 'down' }, s.withTrend ? 'With the 4h and 1h trend.' : 'Not with the 4h and 1h trend: better to skip.'),
      feeWarning(s.entry, s.stop, costFor(data.market)) && h('p', { class: 'down' }, feeWarning(s.entry, s.stop, costFor(data.market))),
      h('p', { class: 'muted' }, s.qty ? `Risk ${currency}${price(s.loss)} to make up to ${currency}${price(s.profit)}, before costs.` : 'Capital is too small for one share.'),
      h('button', { type: 'button', onclick: () => {
        entry.input.value = fixed(s.entry);
        stop.input.value = fixed(s.stop);
        target.input.value = fixed(s.target2);
        update();
        result.scrollIntoView({ block: 'nearest' });
      } }, 'Edit this plan'),
    )));
  };
  for (const f of [capital, risk]) f.input.addEventListener('input', drawCards);
  drawCards();

  $('planner').replaceChildren(
    h('h3', {}, "Today's what-if plan"),
    cardsNote,
    cards,
    h('h3', {}, `My own plan: ${shortName(data.symbol)}`),
    h('p', { class: 'muted' }, 'Type your own entry, stop and target. Keep the target at least 3 times as far as the stop (1:3). The filled-in numbers are only a starting point.'),
    ...(data.symbol.startsWith('^') ? [h('p', { class: 'muted' }, 'An index cannot be bought directly. Use this to practise only.')] : []),
    h('div', { class: 'fields' }, entry.row, stop.row, target.row, capital.row, risk.row),
    result,
    h('button', { type: 'button', onclick: () => { const plan = asPlan(); if (plan) show(plan); } }, 'Show lines on chart'),
    h('fieldset', { class: 'checks' }, h('legend', {}, 'Before you practise, tick all four'), checks.map((c) => c.row)),
    paper,
    h('button', { type: 'button', onclick: () => { const v = values(); prompt(`My own plan: entry ${v.entry}, stop ${v.stop}, target ${v.target}, risk ${v.riskPct}% of ${v.capital}.`, out); } }, 'Copy AI prompt for this plan'),
    paperNote,
    out,
    h('div', { id: 'alerts' }),
  );
  sayLive();
  update();
  /** New candles or a market opening change the cards; typed values stay on screen. */
  return (next: Freshness, read: Analysis) => {
    live = next;
    analysis = read;
    sayLive();
    drawCards();
    update();
  };
}

export function renderAlerts(alerts: Alert[], remove: (id: string) => void) {
  const host = document.getElementById('alerts');
  host?.replaceChildren(
    h('h3', {}, 'Price alerts'),
    ...(alerts.length
      ? alerts.map((a) => h('div', { class: 'row' },
          h('span', {}, `${shortName(a.symbol)} ${a.above ? 'rises to' : 'falls to'} ${price(a.price)}`),
          h('button', { type: 'button', class: 'icon', 'aria-label': `Delete alert ${a.symbol}`, onclick: () => remove(a.id) }, icon(Trash2))))
      : [h('p', { class: 'muted' }, 'Use the bell tool on the chart and click a price. Alerts work while this app is open.')]),
  );
}
