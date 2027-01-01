// Settings for reading comfortably: theme, font, accent colour, text size and the colours for up and down.
import { $ } from './dom.ts';
import { save, stored } from '../data/state.ts';

const THEMES = { auto: 'Same as device', light: 'Light', dark: 'Dark', contrast: 'High contrast' };
const FONTS: Record<string, [string, string]> = {
  plex: ['IBM Plex Sans', "'IBM Plex Sans', system-ui, sans-serif"],
  anek: ['Anek Latin', "'Anek Latin', 'IBM Plex Sans', sans-serif"],
  system: ['System default', 'system-ui, -apple-system, "Segoe UI", sans-serif'],
};
const ACCENTS = { blue: 'Blue', teal: 'Teal', violet: 'Violet', rose: 'Rose', amber: 'Amber' };
const SIZES = { normal: 'Normal', large: 'Large', larger: 'Extra large' };
const COLOURS = { green: 'Green and red', blue: 'Blue and orange' };
const SCALE: Record<string, string> = { normal: '1', large: '1.15', larger: '1.3' };

/** `redraw` runs after a change, because charts read their colours when drawn. */
export function bindDisplay(redraw: () => void) {
  const pick = (id: string, names: Record<string, string>) => {
    const select = $<HTMLSelectElement>(id);
    const fallback = Object.keys(names)[0];
    select.append(...Object.entries(names).map(([value, name]) => new Option(name, value)));
    const wanted = stored(id, fallback);
    select.value = wanted in names ? wanted : fallback;
    select.addEventListener('change', () => { save(id, select.value); apply(); redraw(); });
    return select;
  };
  const theme = pick('theme', THEMES);
  const font = pick('font', Object.fromEntries(Object.entries(FONTS).map(([id, [name]]) => [id, name])));
  const accent = pick('accent', ACCENTS);
  const text = pick('text', SIZES);
  const colours = pick('colours', COLOURS);
  const night = matchMedia('(prefers-color-scheme: dark)');
  const more = matchMedia('(prefers-contrast: more)');

  const apply = () => {
    const { dataset, style } = document.documentElement;
    const contrast = theme.value === 'contrast' || (theme.value === 'auto' && more.matches);
    dataset.theme = contrast || theme.value === 'dark' || (theme.value === 'auto' && night.matches) ? 'dark' : 'light';
    dataset.contrast = contrast ? 'more' : 'normal';
    dataset.colours = colours.value;
    dataset.accent = accent.value;
    style.setProperty('--text', SCALE[text.value]);
    style.setProperty('--font', FONTS[font.value][1]);
    document.querySelector('meta[name=theme-color]')!.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--top').trim());
  };
  for (const device of [night, more]) device.addEventListener('change', () => { if (theme.value === 'auto') { apply(); redraw(); } });

  // Back to the app's first look. Charts read their colours on start, so the page reloads.
  $('reset-look').addEventListener('click', () => {
    for (const key of ['theme', 'font', 'accent', 'text', 'colours']) localStorage.removeItem(key);
    location.reload();
  });
  apply();
}
