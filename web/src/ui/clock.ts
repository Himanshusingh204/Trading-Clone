// Which clock the app shows times in. Trading hours and signals always use the exchange's own clock.
import { MARKETS, tzOffset } from '../../../shared/markets.ts';
import type { MarketId } from '../../../shared/types.ts';
import { $, h } from './dom.ts';
import { market, save, stored } from '../data/state.ts';

let mine = stored<string>('clock', 'mine') !== 'exchange';
const CITY: Record<MarketId, string> = { IN: 'India', US: 'New York', GL: 'UTC' };
const SHORT: Record<MarketId, string> = { IN: 'IST', US: 'ET', GL: 'UTC' };

/** The time zone to write times in. Undefined is this device's own. */
export const zoneFor = (id: MarketId): string | undefined => (mine ? undefined : MARKETS[id].timezone);

const deviceZone = () => new Intl.DateTimeFormat('en', { timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value ?? 'this device';

/** The zone's short name, shown beside a time so it cannot be read as another one. */
export const zoneName = (id: MarketId): string => (mine ? deviceZone() : SHORT[id]);

/**
 * Seconds to add to UTC before drawing a time on a chart. Coins trade around the clock, so for them this
 * device's offset is one fixed number: a chart needs times that only go forward, and they would repeat on
 * the night summer time ends. Exchanges are shut at that hour, so their old candles get the right offset.
 */
export const clockShift = (time: number, id: MarketId): number =>
  mine ? -new Date(id === 'GL' ? Date.now() : time * 1000).getTimezoneOffset() * 60 : tzOffset(time, id);

/** The dropdown under the chart. `changed` redraws everything that shows a time. */
export function bindClock(changed: () => void) {
  const pick = $<HTMLSelectElement>('clock');
  pick.append(h('option', { value: 'mine' }), h('option', { value: 'exchange' }));
  pick.value = mine ? 'mine' : 'exchange';
  pick.addEventListener('change', () => {
    mine = pick.value === 'mine';
    save('clock', pick.value);
    changed();
  });
  const sync = () => {
    pick.options[0].text = `My time (${deviceZone()})`;
    pick.options[1].text = `Exchange time (${CITY[market()]})`;
  };
  sync();
  return sync;
}
