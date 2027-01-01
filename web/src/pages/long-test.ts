// The long test on the Practice page: what the recorder has collected and the gates it must pass.
import { DAYS_NEEDED, PAUSE_R, END_R, judge, type Ledger } from '../../../shared/proof.ts';
import { EXITS, EXIT_IDS } from '../../../shared/signal.ts';
import { getRecord, startRecord } from '../data/api.ts';
import { h } from '../ui/dom.ts';
import { signed, when } from '../ui/format.ts';

export interface RecordStatus { ledger: Ledger; running: boolean; done: number; of: number }

/** Full bars mean "done" here, unlike the limit bars, where full means stop. */
const progress = (share: number, label: string) => h('div', { class: 'meter', role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(share * 100) }, h('i', { style: `width:${Math.min(100, share * 100)}%` }));

function result(ledger: Ledger, exit: 'half' | 'full') {
  const j = judge(ledger, exit);
  const passed = j.gates.filter((g) => g.pass).length;
  return h('details', { open: exit === 'full' },
    h('summary', {}, `${EXITS[exit].name}: ${j.trades ? `${j.trades} trades, ${signed(j.average, 'R')} each` : 'no trades yet'}`),
    j.trades > 0 && h('p', {}, `${j.winRate.toFixed(0)}% won. ${j.ready ? `${passed} of ${j.gates.length} gates passed.` : 'Too early to judge: these numbers will still move a lot.'}`),
    j.fall >= END_R ? h('p', { class: 'notice' }, `It has fallen ${j.fall.toFixed(0)}R from its best. By the plan, this test ends here.`)
      : j.fall >= PAUSE_R ? h('p', { class: 'notice' }, `It has fallen ${j.fall.toFixed(0)}R from its best. By the plan, stop and review it now.`) : null,
    h('ol', { class: 'checklist' }, j.gates.map((g) => {
      const ok = j.ready && g.pass;
      return h('li', {}, h('b', { class: ok ? 'up' : j.ready ? 'down' : 'muted' }, ok ? '✓' : j.ready ? '✕' : '–'), h('span', {}, h('b', {}, `${g.name}: `), g.detail));
    })));
}

export function longTest() {
  const host = h('section', { class: 'block', 'aria-label': 'Long test' });
  const draw = (status: RecordStatus | null) => {
    if (!status) return host.replaceChildren(h('h2', {}, 'The long test'), h('p', { class: 'muted' }, 'This copy runs on a public host, which forgets its files. Run Sangam on your own computer to keep the long test.'));
    const { ledger, running, done, of } = status;
    const days = ledger.days.length;
    const button = h('button', { type: 'button', disabled: running }, running ? `Reading ${done} of ${of} stocks…` : 'Update now');
    button.addEventListener('click', () => void startRecord().then(next, failed));
    host.replaceChildren(
      h('h2', {}, 'The long test'),
      h('p', {}, `The app follows the same rule on all ${of} NIFTY 50 stocks and writes down every trade from now on. After ${DAYS_NEEDED} trading days, about six months, the gates below decide whether the rule is worth anything.`),
      progress(days / DAYS_NEEDED, 'Trading days collected'),
      h('p', {}, h('b', {}, `${days} of ${DAYS_NEEDED} trading days. `), h('span', { class: 'muted' }, ledger.updated ? `Last update ${when(ledger.updated, 'IN')}.` : 'Not started yet. It starts with the first update.')),
      result(ledger, 'full'), result(ledger, 'half'),
      ledger.failed.length ? h('p', { class: 'muted' }, `No prices last time for ${ledger.failed.length} stocks. They are tried again at the next update.`) : '',
      button,
      h('p', { class: 'muted' }, 'It updates by itself once a day while Sangam is running on your computer. Open it at least once a month: older prices cannot be fetched later.'));
  };
  const failed = (e: unknown) => host.replaceChildren(h('h2', {}, 'The long test'), h('p', { class: 'notice' }, (e as Error).message));
  const next = (status: RecordStatus | null) => {
    draw(status);
    if (status?.running) setTimeout(() => { if (host.isConnected) void getRecord().then(next, failed); }, 3000);
  };
  void getRecord().then(next, failed);
  return host;
}
