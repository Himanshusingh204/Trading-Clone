import { h } from './dom.ts';

/** Copies text and says what happened; on a phone over Wi-Fi the clipboard is unavailable, so show it. */
export async function copyInto(out: HTMLElement, text: string) {
  try {
    await navigator.clipboard.writeText(text);
    out.replaceChildren(h('p', {}, 'Copied. Paste it into any AI chat. ', h('a', { href: 'https://chatgpt.com/', target: '_blank', rel: 'noreferrer' }, 'Open ChatGPT')));
  } catch {
    out.replaceChildren(h('p', {}, 'Select and copy this text:'), h('textarea', { rows: 10, readonly: true }, text));
  }
}
