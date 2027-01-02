// What the app is doing, always in sight: a live light in the bar, and a list of what just happened.
import { $, h } from './dom.ts';

export type Mood = 'busy' | 'live' | 'closed' | 'old';
const WORDS: Record<Mood, string> = { busy: 'Updating', live: 'Live', closed: 'Market closed', old: 'Prices are old' };
const KEEP = 40;

const list: { at: Date; text: string; kind: string }[] = [];
let mood: Mood = 'busy';
let updated = 0;

const clock = (d: Date) => {
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  // An app left open overnight must not make yesterday's line look like today's.
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${time}`;
};

/** Writes one line in the list. `kind` colours it: up, down or nothing. */
export function note(text: string, kind = '') {
  // The same thing twice in a row says nothing new, only that it is still so.
  if (list[0]?.text === text) list[0].at = new Date();
  else list.unshift({ at: new Date(), text, kind });
  list.length = Math.min(list.length, KEEP);
  draw();
}

/** Sets the light in the bar. `fresh` means new prices have just arrived. */
export function showMood(next: Mood, fresh = false) {
  mood = next;
  if (fresh) updated = Date.now();
  tick();
}

function tick() {
  const ago = Math.round((Date.now() - updated) / 1000);
  $('live').dataset.mood = mood;
  $('live-word').textContent = WORDS[mood];
  // Says what happened then, so it is not read as the age of the price. Old prices were tried since, so "updated".
  const verb = mood === 'old' ? 'updated' : 'checked';
  $('live-ago').textContent = !updated ? '' : ago < 3 ? `${verb} now` : ago < 90 ? `${verb} ${ago}s ago` : `${verb} ${Math.round(ago / 60)}m ago`;
  $('live').title = updated ? `Prices last updated at ${clock(new Date(updated))}. Press to see what happened.` : 'Getting prices';
}

function draw() {
  const host = $<HTMLDetailsElement>('activity');
  if (!host.open) return;
  $('happened').replaceChildren(...list.map((e) => h('li', {}, h('time', {}, clock(e.at)), h('span', { class: e.kind }, e.text))));
}

export function bindActivity() {
  $('activity').addEventListener('toggle', draw);
  setInterval(tick, 1000);
}
