// The one message line above the chart.
import { $ } from './dom.ts';

export function notice(message: string, ...actions: HTMLElement[]) {
  $('notice').replaceChildren(message, ...actions);
  $('notice').hidden = !message;
}
