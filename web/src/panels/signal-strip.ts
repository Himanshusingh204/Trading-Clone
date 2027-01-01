// The strip above the chart: buy, sell or wait, with stop loss and targets. The same levels are drawn on the chart.
import { RULES } from '../../../shared/smc.ts';
import type { Trade } from '../../../shared/backtest.ts';
import { EXITS, measuredFor } from '../../../shared/signal.ts';
import type { Plan } from '../../../shared/strategy.ts';
import type { MarketId, Side } from '../../../shared/types.ts';
import { $, h } from '../ui/dom.ts';
import { price, signed, when } from '../ui/format.ts';
import { ruleOptions } from './rule-options.ts';
import { chosenExit, chosenRule, current, save } from '../data/state.ts';
import { openTrade } from './trade-list.ts';

const word = (side: Side) => (side === 'long' ? 'Buy' : 'Sell');

/** The last finished trade, clearly marked as over, with a way to see it. */
function lastTrade(trades: Trade[], market: MarketId) {
  const t = trades.at(-1);
  if (!t) return [];
  return [h('small', { class: 'muted last-trade' },
    `Last past trade: ${word(t.side)}, ${when(t.entryTime, market)}, ${t.reason === 'end of data' ? 'open at ' : ''}${signed(t.r, 'R')}. `,
    h('button', { type: 'button', class: 'link', onclick: () => openTrade(trades, trades.length - 1) }, 'Show on chart'))];
}

const chip = (label: string, value: number, cls: string) => h('div', { class: `chip-level ${cls}` }, h('small', {}, label), h('b', {}, price(value)));

function trendChip(label: string, side: Side | null) {
  const [mark, text, cls] = side === 'long' ? ['▲', 'up', 'up'] : side === 'short' ? ['▼', 'down', 'down'] : ['•', 'unclear', 'muted'];
  return h('span', {}, `${label} `, h('b', { class: cls }, `${mark} ${text}`));
}

/** Redraws the strip and returns the levels the chart should draw. */
export function chartCall(): Plan | null {
  const host = $('call-body');
  $('call-note').textContent = `Exit plan: ${EXITS[chosenExit()].name}. ${measuredFor(chosenRule(), chosenExit())}.`;
  const { data, analysis, live } = current;
  if (!data || !analysis) {
    host.replaceChildren();
    return null;
  }
  const { bias, waiting, trades } = analysis;
  const side = live === 'live' ? analysis.side : null;
  const next = side ? null : waiting.find((w) => w.plan) ?? waiting[0];
  const plan = side ? analysis.plan : next?.plan ?? null;
  const text = side ? `${word(side)} now, near ${price(analysis.plan!.entry)} (${RULES[analysis.rule!].name.toLowerCase()}).`
    : next ? next.text
    : analysis.reason;
  const parts = [
    h('b', { class: `badge ${side ?? ''}` }, side ? word(side).toUpperCase() : 'WAIT'),
    h('p', {}, live === 'live' ? text : `Market ${live === 'closed' ? 'closed' : 'data is old'}. ${text}`, side && data.five.length ? h('small', { class: 'muted' }, ` Price from ${when(data.quoteTime ?? data.five.at(-1)!.time, data.market)}.`) : ''),
    h('div', { class: 'trend' },
      trendChip('4h', bias.h4?.side ?? null), trendChip('1h', bias.h1?.side ?? null),
      analysis.reversal ? h('span', {}, 'This rule looks for a turn, so 4h and 1h need not agree')
        : h('span', {}, 'Market ', h('b', { class: bias.state === 'sideways' ? 'down' : 'muted' }, { trend: 'trending', sideways: 'sideways: no entry', mixed: 'no clear direction', 'no history': 'not enough history' }[bias.state]))),
    ...(side ? [] : lastTrade(trades, data.market)),
    ...(plan ? [h('div', { class: 'chips' },
      chip('Entry', plan.entry, ''),
      chip('Stop loss', plan.stop, 'down'),
      ...(plan.half ? [chip('Target 1: close half', plan.target1, 'up')] : []),
      chip('Final target (1:3)', plan.target2, 'up'),
    )] : []),
  ];
  // Replace only on a real change, so screen readers are not told the same thing again.
  if (host.textContent !== parts.map((n) => n.textContent).join('')) host.replaceChildren(...parts);
  return plan;
}

/** `changed` runs when another rule is picked. */
export function bindCallBar(changed: () => void) {
  const pick = $<HTMLSelectElement>('call-rule');
  pick.append(...ruleOptions());
  const sync = () => (pick.value = chosenRule());
  pick.addEventListener('change', () => {
    save('rule', pick.value);
    changed();
  });
  sync();
  return sync;
}
