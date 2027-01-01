// The SMC tab: pick which entry rule the whole app uses, see its levels now, and test it on past data.
import { lotStep, tfLabel } from '../../shared/markets.ts';
import { RULES, RULE_IDS, SMC_IDS } from '../../shared/smc.ts';
import { ENTRY_TF, EXITS, backtest, measuredFor, type Rule } from '../../shared/signal.ts';
import { sizePosition, type Plan } from '../../shared/strategy.ts';
import { shortName } from '../../shared/symbols.ts';
import type { SymbolData } from '../../shared/types.ts';
import { getCandles } from './api.ts';
import { layerSwitch, pictureOf, turnsOf } from './chartview.ts';
import { $, h } from './dom.ts';
import { checklist, levels, price, quantityText, when } from './panels.ts';
import { scoreTable } from './pasttest.ts';
import { nameOf, ruleOptions } from './rules.ts';
import { capitalFor, chosenExit, chosenRule, costFor, current, riskPct, save, state } from './state.ts';
import { tradeList } from './trades.ts';

export interface SmcActions {
  show: (plan: Plan) => void;
  practice: (plan: Plan, qty: number) => string;
  /** Opens the chart on a timeframe. */
  view: (tf: number) => void;
  /** Another rule was picked here. */
  changed: () => void;
}

const CHOICES: Rule[] = ['all', ...RULE_IDS];

let actions: SmcActions | null = null;

/** Structure, open zones and untouched swing points on the three timeframes that matter. Shown even when no entry is allowed. */
function mapOf(data: SymbolData, view: (tf: number) => void) {
  return [240, 60, ENTRY_TF].map((tf) => {
    const { side, breaks, zones, swings } = pictureOf(data, tf);
    const last = breaks.at(-1);
    const turn = turnsOf(data, tf).at(-1);
    const row = (label: string, value: string, cls = '') => [h('dt', {}, label), h('dd', { class: cls }, value)];
    const cls = (long: boolean) => (long ? 'up' : 'down');
    return h('section', { class: 'smc-map' },
      h('div', { class: 'row' }, h('h3', {}, `${tfLabel(tf as 15)}${tf === ENTRY_TF ? ' (entry)' : ' (direction)'}`), h('button', { type: 'button', onclick: () => view(tf) }, 'See on chart')),
      h('dl', { class: 'levels compact' },
        row('Structure', side === 'long' ? '▲ up' : side === 'short' ? '▼ down' : 'unclear', side ? cls(side === 'long') : 'muted'),
        last ? row(last.change ? 'CHoCH at' : 'BOS at', `${price(last.price)}, ${when(last.to, data.market)}`, cls(last.side === 'long')) : [],
        turn ? row('Last reversal', `${turn.side === 'long' ? '▲ up' : '▼ down'} from ${price(turn.tip)}, ${when(turn.time, data.market)}`, cls(turn.side === 'long')) : [],
        zones.filter((z) => z.to === null).flatMap((z) => row(`${z.side === 'long' ? 'Buy' : 'Sell'} ${z.kind === 'ob' ? 'block' : 'gap'}`, `${price(z.low)} – ${price(z.high)}`, cls(z.side === 'long'))),
        swings.high ? row('Stops above', price(swings.high)) : [],
        swings.low ? row('Stops below', price(swings.low)) : []));
  });
}

/** What the chosen rule says right now. Redrawn after each refresh. */
export function updateSmc() {
  const { data, analysis, live } = current;
  const host = document.getElementById('smc-setup');
  if (!data || !analysis || !actions || !host) return;
  $('smc-map').replaceChildren(...mapOf(data, actions.view));
  const { show, practice } = actions;
  const button = (label: string, run: () => void, cls = '') => h('button', { type: 'button', class: cls, onclick: run }, label);
  const { plan: p, side, bias } = analysis;

  if (side && p && live === 'live') {
    const size = sizePosition(capitalFor(data.market), riskPct(), p.entry, p.stop, lotStep(data.market));
    const said = h('p', { class: 'muted', 'aria-live': 'polite' });
    host.replaceChildren(
      h('div', { class: `card ${side}` }, h('h2', {}, side === 'long' ? 'Buy setup' : 'Sell setup'), h('p', {}, `${RULES[analysis.rule!].name} on the last closed 15m candle${analysis.reversal ? '. It can go against the bigger trend.' : ', with the 4h and 1h trend.'}`)),
      levels(p),
      h('p', {}, quantityText(data.market, size, p.half)),
      button('Show lines on chart', () => show(p)),
      ...(size.qty ? [button('Practice this trade', () => (said.textContent = practice(p, size.qty)), 'primary')] : []),
      said,
    );
    return;
  }

  const title = analysis.reversal ? (analysis.waiting.length ? 'A turn may be forming' : 'No reversal now') : bias.state === 'sideways' ? 'Sideways: no entry' : bias.side ? 'No entry yet' : 'No clear direction';
  host.replaceChildren(
    h('div', { class: 'card' }, h('h2', {}, title), h('p', {}, live === 'live' ? analysis.reason : `The market is not live. ${analysis.reason}`)),
    checklist(analysis),
    ...analysis.waiting.flatMap(({ rule, text, plan }) => [
      h('h3', {}, RULES[rule].name),
      h('p', {}, text),
      ...(plan ? [levels(plan), button('Show these levels on chart', () => show(plan))] : []),
    ]),
  );
}

/** One row per rule, and the same entries without the trend checks for comparison. */
function testTable(all: SymbolData[]) {
  const trades = (settings: Parameters<typeof backtest>[3]) => all.flatMap((d) => backtest(d, d.market, costFor(d.market), { exit: chosenExit(), ...settings }).trades);
  return scoreTable('Rule', [
    ...CHOICES.map((rule) => ({ name: nameOf(rule), trades: trades({ rule }) })),
    { name: 'All SMC rules, without the checks', trades: trades({ filtered: false }) },
  ]);
}

const howToRead = () => `Exit plan: ${EXITS[chosenExit()].name} (change it in Settings; Past test compares both). "Per trade" decides: above zero made money after costs.`;

function testOne(data: SymbolData, out: HTMLElement) {
  const { trades } = backtest(data, data.market, costFor(data.market), { rule: chosenRule(), exit: chosenExit() });
  out.replaceChildren(
    testTable([data]),
    h('p', { class: 'muted' }, `${howToRead()} One symbol gives few trades, so test the whole list too.`),
    h('h3', {}, `Trades: ${nameOf(chosenRule())}`),
    trades.length ? tradeList(trades, data.market) : h('p', { class: 'muted' }, 'No entry passed every check. Past test says why.'),
  );
}

async function testList(button: HTMLButtonElement, out: HTMLElement) {
  button.disabled = true;
  const list = state.watch[current.data!.market];
  const found: SymbolData[] = [];
  for (const [i, symbol] of list.entries()) {
    if (!button.isConnected) return;
    button.textContent = `Loading ${i + 1} of ${list.length}…`;
    const next = await getCandles(symbol, state.source).catch(() => null);
    if (next) found.push(next);
  }
  button.textContent = 'Test my whole list again';
  button.disabled = false;
  out.replaceChildren(
    testTable(found),
    h('p', { class: 'muted' }, `Tested on ${found.map((d) => shortName(d.symbol)).join(', ')}. ${howToRead()}`),
  );
}

/** Builds the tab for a newly opened symbol or a newly picked rule. */
export function renderSmc(next: SmcActions) {
  actions = next;
  const data = current.data!;
  const rule = chosenRule();
  const pick = h('select', {}, ruleOptions());
  pick.addEventListener('change', () => {
    save('rule', pick.value);
    next.changed();
  });
  const out = h('div', { class: 'ai-out', 'aria-live': 'polite' });
  const listButton = h('button', { type: 'button' }, 'Test my whole list');
  listButton.addEventListener('click', () => void testList(listButton, out));

  $('smc').replaceChildren(
    h('p', { class: 'muted' }, `${rule === 'reversal' ? `Looks for the point where a stretched move turns around on ${ENTRY_TF}m.` : `Look at 4h and 1h for direction, then enter on ${ENTRY_TF}m.`} The rule picked here is used on every page.`),
    h('label', { class: 'field' }, 'Entry rule', pick),
    rule === 'reversal' ? h('p', { class: 'notice' }, `${measuredFor(rule, chosenExit())}. Trading against the trend is risky: use it to study turns, not with real money.`) : '',
    h('details', {}, h('summary', {}, 'Rules'),
      (rule === 'all' ? SMC_IDS : [rule]).map((id) => [h('h3', {}, RULES[id].name), h('ul', {}, RULES[id].text.map((line) => h('li', {}, line)))]).flat(),
      h('h3', {}, 'For every rule'),
      h('ul', {}, [
        ...(rule === 'reversal' ? ['4h and 1h do not have to agree, because this rule looks for the turn itself.'] : [
          '4h and 1h must both point the same way, and the entry must go with them.',
          'No entry while 1h is moving sideways.',
        ]),
        'No entry if the stop is so close that fees would use up more than 15% of the risk.',
        ...EXITS[chosenExit()].steps,
        'Anything still open closes at the end of the day.',
      ].map((line) => h('li', {}, line)))),
    h('div', { id: 'smc-setup', class: 'ai-out' }),
    h('h3', {}, 'SMC map'),
    layerSwitch('smc', 'Draw zones and breaks on the chart'),
    layerSwitch('turns', 'Mark reversals on the chart'),
    layerSwitch('trades', 'Draw past trades, entry to exit'),
    h('p', { class: 'muted' }, 'BOS: price broke a swing point and the direction goes on. CHoCH: it broke the other way, so the direction may be turning. Blocks and gaps are zones to watch, not signals. Stops usually sit beyond the last untouched high and low.'),
    h('div', { id: 'smc-map', class: 'ai-out' }),
    h('h3', {}, 'Back-test'),
    h('button', { type: 'button', class: 'primary', onclick: () => testOne(current.data!, out) }, `Test on ${shortName(data.symbol)}`),
    listButton,
    out,
  );
  updateSmc();
}
