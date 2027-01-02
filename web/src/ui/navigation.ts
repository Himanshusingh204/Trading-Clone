// Which page, side tab or phone screen is open, and the address that goes with it.
import { locate } from '../chart/chart-area.ts';
import { save, stored } from '../data/state.ts';
import { $ } from './dom.ts';

export const onPhone = () => matchMedia('(max-width: 900px)').matches;

/** Views that fill the window. All others are parts of the chart page. */
export const PAGES: Record<string, string> = { markets: 'explore', test: 'test-page', journal: 'journal-page', guide: 'guide' };
/** What the address shows, so the Back button works and a page can be bookmarked. */
const ROUTES: Record<string, string> = { chart: 'chart', watch: 'stocks', plan: 'signal', smc: 'smc', planner: 'planner', coach: 'ai', markets: 'markets', test: 'past-test', journal: 'practice', guide: 'learn', results: 'chart-past-test' };
/** One line under the side tabs: what the tab is for and what to do there. */
const TIPS: Record<string, string> = {
  plan: 'Read the answer, then the five checks. Wait means do nothing.',
  smc: 'Pick an entry rule. The map shows zones on 4h, 1h and 15m.',
  planner: 'Type entry, stop and target to see the quantity and what you could lose.',
  results: 'What this rule did on old prices. Press a trade to see it on the chart.',
  coach: 'Ask for a second opinion. Check every price it gives.',
};
const TITLES: Record<string, string> = { markets: 'Markets', test: 'Past test', journal: 'Practice', guide: 'Learn' };
const SIDE = ['plan', 'smc', 'planner', 'results', 'coach'];

/** What a view must draw when it opens. `app/redraw.ts` fills this in. */
export const viewEvents: { entered: (view: string, before: string) => void } = { entered: () => {} };

export const openView = () => document.body.dataset.view ?? 'chart';
/** The side tab last read, so coming back to the chart finds it open again. */
let sideTab = 'plan';

/** Slides the marker of a bar to the chosen item. The first time it is simply put there. */
function glide(bar: HTMLElement, item: HTMLElement | null | undefined) {
  if (!item?.offsetWidth) return;
  bar.style.setProperty('--x', `${item.offsetLeft}px`);
  bar.style.setProperty('--w', `${item.offsetWidth}px`);
  if (!bar.hasAttribute('data-ready')) requestAnimationFrame(() => bar.setAttribute('data-ready', ''));
}

const markBars = () => {
  const one = (bar: string, item: string) => glide(document.querySelector<HTMLElement>(bar)!, document.querySelector<HTMLElement>(`${bar} ${item}`));
  one('.nav', '[aria-current]');
  one('.tabs', '[aria-selected=true]');
  one('.dock', '> :is([aria-current], [data-here])');
};

/** Pages run under the glass bars, so they must know how tall the bars are. Text size and screen size change that. */
export function watchBars() {
  const measure = () => {
    for (const [name, bar] of [['--bar', '.top'], ['--foot', '.dock']]) document.body.style.setProperty(name, `${document.querySelector<HTMLElement>(bar)!.offsetHeight}px`);
    markBars();
  };
  const watch = new ResizeObserver(measure);
  for (const bar of ['.top', '.dock', '.nav', '.tabs']) watch.observe(document.querySelector(bar)!);
  measure();
}

/** The order of the buttons, so a page can come in from the side its button is on. */
const ORDER = ['watch', 'chart', ...SIDE, 'markets', 'test', 'journal', 'guide'];

/** Opens a page, a side tab, or on a phone one full screen. */
export function setView(view: string, address: 'push' | 'replace' | 'keep' = 'push') {
  // A computer shows list, chart and side panel together, so "chart" means all three.
  if (!onPhone() && (view === 'chart' || view === 'watch')) view = sideTab;
  // A phone has no room beside the chart.
  if (onPhone() && view === 'results') view = 'test';
  if (SIDE.includes(view)) sideTab = view;
  const page = PAGES[view];
  const before = openView();
  document.body.style.setProperty('--from', String(Math.sign(ORDER.indexOf(view) - ORDER.indexOf(before))));
  document.body.dataset.view = view;
  document.querySelector('main')!.hidden = !!page;
  for (const [name, id] of Object.entries(PAGES)) $(id).hidden = name !== view;

  const mark = (b: HTMLElement, on: boolean) => (on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  for (const b of document.querySelectorAll<HTMLElement>('.nav button')) mark(b, b.dataset.view === (page ? view : 'chart'));
  for (const b of document.querySelectorAll<HTMLElement>('.dock button')) mark(b, b.dataset.view === view);
  $('more').toggleAttribute('data-here', !!$('more').querySelector('[aria-current]'));
  const panel = SIDE.includes(view) ? view : sideTab;
  for (const b of document.querySelectorAll<HTMLElement>('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.view === panel));
  $('tip').textContent = TIPS[panel];
  markBars();
  document.title = TITLES[view] ? `${TITLES[view]}, Sangam` : 'Sangam: six timeframes, one decision';
  const route = `#/${ROUTES[!page && !onPhone() && view === 'plan' ? 'chart' : view]}`;
  if (address !== 'keep' && location.hash !== route) history[address === 'push' ? 'pushState' : 'replaceState'](null, '', route);

  // A chart drawn while hidden had no width to fit itself to.
  const seen = (v: string) => !PAGES[v] && (!onPhone() || v === 'chart');
  if (seen(view) && !seen(before)) setTimeout(() => { if (document.querySelector('#charts .locate[aria-pressed=true]')) locate(); }, 60);
  viewEvents.entered(view, before);
}

/** Shows what the address asks for: at the start, and after Back or Forward. */
export function followAddress(address: 'replace' | 'keep' = 'keep') {
  const name = location.hash.replace(/^#\/?/, '');
  setView(Object.keys(ROUTES).find((view) => ROUTES[view] === name) ?? 'chart', address);
}

/** The stock list and the signal panel can be put away to give the chart the whole width. */
export function bindPanes() {
  const away = new Set(stored<string[]>('away', innerWidth < 1200 ? ['list'] : []));
  const apply = () => {
    for (const name of ['list', 'side']) {
      document.body.toggleAttribute(`data-no-${name}`, away.has(name));
      $(`pane-${name}`).setAttribute('aria-pressed', String(!away.has(name)));
    }
  };
  const turn = (name: string) => {
    if (!away.delete(name)) away.add(name);
    save('away', [...away]);
    apply();
  };
  for (const name of ['list', 'side']) $(`pane-${name}`).addEventListener('click', () => turn(name));
  // Asking for a side tab brings the panel back.
  for (const b of document.querySelectorAll<HTMLElement>('[data-go]')) b.addEventListener('click', () => { if (SIDE.includes(b.dataset.go!) && away.has('side')) turn('side'); });
  apply();
}

export function bindPages() {
  for (const b of document.querySelectorAll<HTMLElement>('.nav button, .tabs button, .dock button, [data-go]')) {
    b.addEventListener('click', () => setView(b.dataset.view ?? b.dataset.go!));
  }
  // One choice is all these menus are for, so they close after it.
  for (const menu of [$<HTMLDetailsElement>('more'), $<HTMLDetailsElement>('viewmenu')]) {
    for (const b of menu.querySelectorAll('button')) b.addEventListener('click', () => (menu.open = false));
  }
  addEventListener('popstate', () => followAddress());
  // Turning a phone or resizing the window can swap the layout under an open view.
  matchMedia('(max-width: 900px)').addEventListener('change', () => setView(onPhone() && location.hash === '#/chart' ? 'chart' : openView(), 'replace'));
  // Arrow keys move along the tabs, as screen readers announce.
  const tabs = [...document.querySelectorAll<HTMLElement>('.tabs button')];
  for (const [i, tab] of tabs.entries()) {
    tab.addEventListener('keydown', (e) => {
      const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!by) return;
      const next = tabs[(i + by + tabs.length) % tabs.length];
      next.focus();
      next.click();
    });
  }
  // The guide's table of contents scrolls instead of changing the address, which may hold the access key.
  for (const b of document.querySelectorAll<HTMLElement>('[data-scroll]')) {
    b.addEventListener('click', () => $(b.dataset.scroll!).scrollIntoView());
  }
}
