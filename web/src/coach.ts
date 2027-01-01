import { Check, Copy, ImageUp, Sparkles, X } from 'lucide';
import { LANGUAGES, type CoachReport } from '../../shared/coach.ts';
import { checkAiPlan } from '../../shared/planner.ts';
import { PROMPTS, buildPrompt, type PromptId } from '../../shared/prompt.ts';
import { copyInto } from './copy.ts';
import { askCoach } from './api.ts';
import { $, h, icon } from './dom.ts';

const MAX_SIDE = 2000;

/** Shrinks large screenshots before upload; keeps price labels readable. */
async function prepare(file: Blob): Promise<{ type: string; data: string; url: string }> {
  if (!file.type.startsWith('image/')) throw new Error('That file is not an image.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = h('canvas', { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let url = canvas.toDataURL('image/png');
  if (url.length > 6_000_000) url = canvas.toDataURL('image/jpeg', 0.9);
  const [head, data] = url.split(',');
  return { type: head.slice(5, head.indexOf(';')), data, url };
}

export function report(r: CoachReport, last = NaN) {
  const verdict = { long: 'Possible long', short: 'Possible short', wait: 'Wait' }[r.verdict];
  const list = (title: string, items: string[]) => items.length ? [h('h3', {}, title), h('ul', {}, items.map((t) => h('li', {}, t)))] : [];
  const marks = (title: string, items: string[], good: boolean) => [
    h('h3', {}, title),
    h('ul', { class: 'marks' }, items.map((t) => h('li', {}, h('span', { class: good ? 'up' : 'down' }, icon(good ? Check : X)), t))),
  ];
  return [
    h('h2', { class: r.verdict === 'long' ? 'up' : r.verdict === 'short' ? 'down' : '' }, verdict),
    h('p', { class: 'muted' }, `Confidence: ${r.confidence}`),
    h('p', {}, r.summary),
    ...(last > 0 ? checkAiPlan(r, last).map((w) => h('p', { class: 'notice' }, w)) : []),
    h('dl', { class: 'levels' },
      h('dt', {}, 'Entry'), h('dd', {}, r.entry || 'none'),
      h('dt', {}, 'Stop'), h('dd', {}, r.stop || 'none'),
      h('dt', {}, 'Targets'), h('dd', {}, r.targets.join(', ') || 'none'),
    ),
    h('p', {}, h('b', {}, 'Idea is wrong if: '), r.invalidation),
    ...marks('Do', r.do, true),
    ...marks('Do not', r.dont, false),
    ...list('What the AI sees', r.observations),
    ...list('Bull case', r.bull_case),
    ...list('Bear case', r.bear_case),
    h('p', {}, h('b', {}, 'Risk: '), r.risk_note),
    h('p', { class: 'muted' }, 'An AI can misread a chart. Check every price yourself.'),
  ];
}

const SENDS = {
  'claude-cli': 'Review sends the image and notes to Claude through the claude command on this PC. It counts against your Claude plan limits.',
  gemini: 'Review sends the image and notes to Google Gemini. On the free tier Google may use them to improve its products, so keep personal details out of screenshots.',
  ollama: 'Review runs on your own computer with Ollama. Nothing leaves it, and it can take a few minutes.',
  anthropic: 'Review sends the image and notes to Anthropic and costs a little per use.',
};

/** Lets the page say which AI is used and hand over a chart picture. */
export function setupCoach(context: () => string, lastPrice: () => number) {
  const sends = h('p', { class: 'muted' });
  let image: { type: string; data: string; url: string } | null = null;
  const out = h('div', { class: 'panel-out', 'aria-live': 'polite', style: 'display:flex;flex-direction:column;gap:12px' });
  const preview = h('div', {});
  const note = h('textarea', { rows: 2, placeholder: 'For example: I am thinking of buying here', maxlength: 2000 });
  const language = h('select', {}, LANGUAGES.map((l) => h('option', {}, l)));
  const useData = h('input', { type: 'checkbox', checked: true });
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const fail = (e: unknown) => out.replaceChildren(h('p', { class: 'notice' }, (e as Error).message));

  const setImage = async (blob: Blob | null | undefined) => {
    if (!blob) return;
    try {
      image = await prepare(blob);
      preview.replaceChildren(
        h('img', { src: image.url, alt: 'The chart picture you chose for AI review', style: 'max-width:100%;border-radius:8px' }),
        h('button', { type: 'button', onclick: () => { image = null; file.value = ''; preview.replaceChildren(); } }, icon(X), 'Remove image'),
      );
    } catch (e) {
      fail(e);
    }
  };
  file.addEventListener('change', () => setImage(file.files?.[0]));

  const drop = h('div', {
    class: 'drop', role: 'button', tabindex: 0,
    onclick: () => file.click(),
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } },
    ondragover: (e: DragEvent) => { e.preventDefault(); drop.classList.add('over'); },
    ondragleave: () => drop.classList.remove('over'),
    ondrop: (e: DragEvent) => { e.preventDefault(); drop.classList.remove('over'); void setImage(e.dataTransfer?.files[0]); },
  }, icon(ImageUp), 'Drop a chart screenshot, paste it, or tap to choose');
  document.addEventListener('paste', (e) => {
    const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
    if (item) void setImage(item.getAsFile());
  });

  const review = h('button', { class: 'primary', type: 'button' }, icon(Sparkles), 'Review chart');
  review.addEventListener('click', async () => {
    review.disabled = true;
    out.replaceChildren(h('p', { class: 'muted' }, 'Reading the chart. This can take a minute.'));
    try {
      const result = await askCoach({
        image: image ? { type: image.type, data: image.data } : undefined,
        note: note.value,
        context: useData.checked ? context() : '',
        language: language.value,
      });
      out.replaceChildren(...report(result, useData.checked ? lastPrice() : NaN));
    } catch (e) {
      fail(e);
    } finally {
      review.disabled = false;
    }
  });

  const question = h('select', {}, PROMPTS.map((p) => h('option', { value: p.id }, p.label)));
  const copied = h('div', { 'aria-live': 'polite' });
  const prompt = (id: PromptId, extra: string, target: HTMLElement) =>
    copyInto(target, buildPrompt(id, [useData.checked ? context() : '', extra].filter(Boolean).join('\n'), language.value));
  const copy = h('button', { type: 'button' }, icon(Copy), 'Copy AI prompt');
  copy.addEventListener('click', () => void prompt(question.value as PromptId, note.value, copied));

  const answer = h('div', { class: 'ai-out', 'aria-live': 'polite' });
  const quick = h('button', { class: 'primary', type: 'button' }, icon(Sparkles), 'Make me a plan for this symbol');
  quick.addEventListener('click', () => void plan(quick, answer));

  $('coach').replaceChildren(
    h('div', { class: 'card' }, h('h2', {}, 'Ask AI'), h('p', {}, 'A second opinion from real numbers on your screen. It can be wrong, so check every price.')),
    quick, answer,
    h('h3', {}, 'Or show it a chart picture'),
    drop, file, preview,
    h('label', { class: 'field' }, 'Your question or idea (optional)', note),
    h('label', { class: 'field' }, 'Answer language', language),
    h('label', {}, useData, ' Include the numbers for the symbol on screen'),
    review,
    sends,
    h('p', { class: 'muted' }, 'Turn the box off if your screenshot is of a different symbol.'),
    out,
    h('details', {}, h('summary', {}, 'Use ChatGPT or another AI instead'),
      h('label', { class: 'field' }, 'What do you want to ask?', question),
      copy, copied),
  );
  /** A plan from the numbers alone, for the Signal tab. */
  const plan = async (button: HTMLButtonElement, target: HTMLElement) => {
    const last = lastPrice();
    const data = context();
    button.disabled = true;
    target.replaceChildren(h('p', { class: 'muted' }, 'The AI is writing a plan. This can take a minute.'));
    try {
      const result = await askCoach({ context: data, note: 'Make an intraday plan from these numbers.', language: language.value });
      target.replaceChildren(...report(result, last));
    } catch (e) {
      target.replaceChildren(h('p', { class: 'notice' }, (e as Error).message));
    } finally {
      button.disabled = false;
    }
  };

  return {
    plan,
    showAi: (ai: keyof typeof SENDS, ready: boolean) => (sends.textContent = ready ? SENDS[ai] : 'AI is not set up yet. Free: put GEMINI_API_KEY in the .env file and restart. Or open "Use ChatGPT or another AI instead" below.'),
    attach: (picture: Blob) => void setImage(picture),
    prompt,
  };
}
