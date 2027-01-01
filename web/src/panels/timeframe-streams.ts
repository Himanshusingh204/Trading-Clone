// Sangam means a place where rivers meet. Six timeframes flow in, and one answer comes out.
import type { FrameView } from '../../../shared/signal.ts';
import type { Side } from '../../../shared/types.ts';
import { TREND_SCORE } from '../../../shared/bias.ts';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag: string, attrs: Record<string, string | number>, text?: string) => {
  const el = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  if (text) el.textContent = text;
  return el;
};

/** The symbol drawn last. A refresh of the same one must not play the animation again. */
let drawn = '';

/** Each stream is one timeframe: its colour is the direction, its width how strong the reading is. */
export function confluence(symbol: string, frames: FrameView[], side: Side | null): SVGElement {
  const way = (score: number | undefined) => (score === undefined ? 'no data' : score >= TREND_SCORE ? 'up' : score <= -TREND_SCORE ? 'down' : 'unclear');
  const svg = s('svg', { viewBox: '0 0 320 156', class: symbol === drawn ? 'confluence' : 'confluence fresh', role: 'img', 'aria-label': frames.map((f) => `${f.label} ${way(f.reading?.score)}`).join(', ') }) as SVGElement;
  drawn = symbol;
  const meet = 246;
  const middle = 78;
  frames.forEach((f, i) => {
    const y = 13 + i * 26;
    const to = middle + (i - 2.5) * 5;
    const dir = way(f.reading?.score);
    svg.append(
      s('text', { x: 0, y: y + 5, class: 'name' }, f.label),
      s('path', { d: `M84 ${y}C160 ${y} 168 ${to} ${meet} ${to}`, class: dir.replace(' ', '-'), pathLength: 1, 'stroke-width': (2 + Math.abs(f.reading?.score ?? 0) / 16).toFixed(1) }),
      s('text', { x: 32, y: y + 5, class: `way ${dir.replace(' ', '-')}` }, dir),
    );
  });
  svg.append(
    s('path', { d: `M${meet} ${middle}H318`, pathLength: 1, class: `trunk ${side === 'long' ? 'up' : side === 'short' ? 'down' : 'unclear'}` }),
    s('circle', { cx: meet + 8, cy: middle, r: 20, class: `meet ${side === 'long' ? 'up' : side === 'short' ? 'down' : 'unclear'}` }),
  );
  return svg;
}
