import { alertHit } from '../../shared/planner.ts';
import { getCandles } from './api.ts';
import { h } from './dom.ts';
import { price } from './panels.ts';
import { renderAlerts, type Alert } from './planner.ts';
import { notify, toast } from './toast.ts';

/** Price alerts kept in this browser. They only fire while the app is open. */
export function createAlerts(source: () => string, notice: (message: string, ...actions: HTMLElement[]) => void) {
  let list: Alert[] = [];
  try {
    list = JSON.parse(localStorage.getItem('alerts') ?? '[]');
  } catch {
    // A damaged entry must not stop the app from opening.
  }
  const draw = () => renderAlerts(list, (id) => keep(list.filter((a) => a.id !== id)));
  const keep = (next: Alert[]) => {
    list = next;
    localStorage.setItem('alerts', JSON.stringify(next));
    draw();
  };

  return {
    draw,
    add(symbol: string, level: number, last: number) {
      keep([...list, { id: `${Date.now()}`, symbol, price: level, above: level >= last }]);
      // Asked only when the first alert is made; without it the message still shows in the app.
      if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
      toast(`Alert set at ${price(level)}. It works while this app is open.`);
    },
    async check() {
      for (const symbol of new Set(list.map((a) => a.symbol))) {
        const last = await getCandles(symbol, source()).then((d) => d.five.at(-1)?.close, () => undefined);
        if (last === undefined) continue;
        for (const hit of list.filter((a) => a.symbol === symbol && alertHit(a, last))) {
          const message = `${symbol.replace(/\.NS$/, '')} reached ${price(hit.price)} (last ${price(last)}).`;
          keep(list.filter((a) => a.id !== hit.id));
          notice(message, h('button', { type: 'button', onclick: () => notice('') }, 'OK'));
          void notify('Sangam price alert', message);
        }
      }
    },
  };
}
