import { createElement, type IconNode } from 'lucide';

type Attrs = Record<string, string | number | boolean | ((e: any) => void) | undefined>;
type Child = Node | string | number | false | null | undefined;

/** Builds elements with text nodes only, so data and AI output can never inject HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Child | Child[])[]) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (typeof value === 'function') el.addEventListener(name.slice(2), value);
    else el.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children.flat()) {
    if (child === false || child === null || child === undefined) continue;
    el.append(child instanceof Node ? child : String(child));
  }
  return el;
}

/** A dropdown with its label above it. */
export function choice(label: string, options: [value: string, name: string][], changed: (value: string) => void) {
  const select = h('select', {}, options.map(([value, name]) => h('option', { value }, name)));
  select.addEventListener('change', () => changed(select.value));
  return { select, field: h('label', { class: 'field' }, label, select) };
}

export function download(text: string, name: string, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

export const icon = (node: IconNode) => createElement(node, { 'aria-hidden': 'true' });
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
