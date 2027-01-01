// Which clock the app shows times in. Trading hours and signals always use the exchange's own clock.
import { tzOffset } from '../../shared/markets.ts';
import type { MarketId } from '../../shared/types.ts';
import { $, h } from './dom.ts';
import { market, save, stored } from './state.ts';

let mine = stored<string>('clock', 'mine') !== 'exchange';
const CITY: Record<MarketId, string> = { IN: 'India', US: 'New York', GL: 'UTC' };

/**
 * Seconds to add to UTC before showing a time. This device's offset is one fixed number, because a
 * chart needs times that only go forward, and they would repeat on the night summer time ends.
 */
export const clockShift = (time: number, id: MarketId): number => (mine ? -new Date().getTimezoneOffset() * 60 : tzOffset(time, id));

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
  const zone = new Intl.DateTimeFormat('en', { timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value;
  const sync = () => {
    pick.options[0].text = `My time (${zone ?? 'this device'})`;
    pick.options[1].text = `Exchange time (${CITY[market()]})`;
  };
  sync();
  return sync;
}
