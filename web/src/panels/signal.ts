// The Signal tab: Buy, Sell or Wait, and the checks behind the answer.
import { NotebookPen, Sparkles } from 'lucide';
import { steps, halfOf } from '../../../shared/planner.ts';
import { candlePattern } from '../../../shared/indicators.ts';
import { closedOnly } from '../../../shared/resample.ts';
import { MARKETS, lotStep } from '../../../shared/markets.ts';
import { asOfTime, freshness, type Freshness } from '../../../shared/freshness.ts';
import { buildFrames, sizePosition, type Plan } from '../../../shared/strategy.ts';
import { EXITS, analyze, backtest, unlessLate, type Analysis } from '../../../shared/signal.ts';
import { RULES } from '../../../shared/smc.ts';
import type { MarketId, SymbolData } from '../../../shared/types.ts';
import { tradingViewUrl } from '../../../shared/links.ts';
import { confluence } from './timeframe-streams.ts';
import { $, h, icon } from '../ui/dom.ts';
import { price, signed, tone, when } from '../ui/format.ts';
import { capitalFor, chosenExit, chosenRule, costFor, riskPct as savedRisk } from '../data/state.ts';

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

