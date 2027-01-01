// The line under the price: whether the market is open, when that changes, and the time right now.
import { MARKETS } from '../../../shared/markets.ts';
import { formatNow, formatSpan, session } from '../../../shared/time.ts';
import type { MarketId } from '../../../shared/types.ts';
import { market } from '../data/state.ts';
import { zoneFor, zoneName } from './clock.ts';
import { $, h } from './dom.ts';
import { when } from './format.ts';

const NAME: Record<MarketId, string> = { IN: 'NSE', US: 'US market', GL: 'Crypto' };

export function drawMarketStatus() {
  const id = market();
  const now = Math.floor(Date.now() / 1000);
  const { open, changesAt } = session(id, now);
  const state = id === 'GL' ? `${MARKETS[id].label}: open all day (gold and oil pause at weekends)`
    : `${NAME[id]} ${open ? 'open' : 'closed'}${changesAt === null ? '' : open ? `, closes in ${formatSpan(changesAt - now)}` : `, opens ${when(changesAt, id)} (in ${formatSpan(changesAt - now)})`}`;
  $('session').dataset.open = String(open);
  $('session').replaceChildren(h('b', {}, state), h('span', {}, `Now ${formatNow(now, zoneFor(id))} ${zoneName(id)}`));
}

export function startMarketStatus() {
  drawMarketStatus();
  setInterval(() => { if (!document.hidden) drawMarketStatus(); }, 1000);
}
