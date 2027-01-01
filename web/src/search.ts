import { findSymbols } from './api.ts';
import { $, h } from './dom.ts';

/** Names and symbols offered while typing. */
export function suggestions(pick: (symbol: string) => void) {
  const input = $<HTMLInputElement>('symbol');
  const box = $('suggest');
  let timer: number | undefined;
  const close = () => { clearTimeout(timer); box.hidden = true; };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const text = input.value.trim();
    if (text.length < 2) return close();
    timer = window.setTimeout(async () => {
      const matches = await findSymbols(text).catch(() => []);
      // The answer may arrive after the user has moved on.
      if (input.value.trim() !== text || document.activeElement !== input) return;
      box.replaceChildren(...matches.map((m) => h('button', {
        type: 'button',
        // Keeps the input focused until the click has happened.
        onmousedown: (e: Event) => e.preventDefault(),
        onclick: () => { close(); input.value = m.symbol; input.blur(); pick(m.symbol); },
      }, h('b', {}, m.symbol), h('small', {}, m.name))));
      box.hidden = !matches.length;
    }, 300);
  });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' || e.key === 'Enter') close(); });
}
