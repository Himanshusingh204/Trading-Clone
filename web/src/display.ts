// Settings for reading comfortably: theme, text size and the colours for up and down.
import { $ } from './dom.ts';
import { save, stored } from './state.ts';

const THEMES = { auto: 'Same as device', light: 'Light', dark: 'Dark', contrast: 'High contrast' };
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
    style.setProperty('--text', SCALE[text.value]);
    document.querySelector('meta[name=theme-color]')!.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--surface').trim());
  };
  for (const device of [night, more]) device.addEventListener('change', () => { if (theme.value === 'auto') { apply(); redraw(); } });
  apply();
}
