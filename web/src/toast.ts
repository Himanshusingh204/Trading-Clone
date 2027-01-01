import { note } from './activity.ts';
import { $, h } from './dom.ts';

/** A short message that leaves on its own. `undo` adds a button that takes the change back. */
export function toast(message: string, undo?: () => void) {
  note(message);
  const leave = () => { box.classList.add('leaving'); setTimeout(() => box.remove(), 180); };
  const box = h('div', { class: 'toast' }, h('span', {}, message));
  if (undo) box.append(h('button', { type: 'button', class: 'undo', onclick: () => { undo(); leave(); } }, 'Undo'));
  box.append(h('button', { type: 'button', 'aria-label': 'Close message', onclick: leave }, '✕'));
  $('toasts').append(box);
  while ($('toasts').children.length > 3) $('toasts').firstElementChild!.remove();
  setTimeout(leave, 6000);
}

/** System notification. Android only allows it through a service worker; needs localhost or HTTPS. */
export async function notify(title: string, body: string) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return toast(body);
  const worker = await navigator.serviceWorker?.getRegistration();
  if (worker) await worker.showNotification(title, { body, icon: '/apple-touch-icon.png' });
  else new Notification(title, { body });
}

if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => {});
