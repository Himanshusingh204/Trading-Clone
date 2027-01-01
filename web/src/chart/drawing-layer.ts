// Paints the hand-drawn shapes on top of the candles, and finds the one under a click.
import type { ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts';
import { distanceToLine, extensionLevels, snapTime, type Drawing, type Point } from '../../../shared/draw.ts';
import { fibLevels } from '../../../shared/planner.ts';
import type { Candle } from '../../../shared/types.ts';

type Line = [x1: number, y1: number, x2: number, y2: number];
/** A drawing turned into pixels. */
interface Geometry { lines: Line[]; fill?: [number, number][]; ellipse?: [number, number, number, number]; labels?: [string, number, number][] }

/** Shapes never change the price scale. */
export class Shapes implements ISeriesPrimitive<Time> {
  private host: SeriesAttachedParameter<Time> | null = null;
  private shapes: Drawing[] = [];
  private bars: Candle[] = [];
  private toTime: (time: number) => Time = (t) => t as Time;
  private colors = { line: '#888', fill: '#8882', text: '#888' };
  private width = 0;
  private height = 0;

  attached(host: SeriesAttachedParameter<Time>) {
    this.host = host;
  }

  set(shapes: Drawing[], bars: Candle[], toTime: (time: number) => Time, colors: Shapes['colors']) {
    Object.assign(this, { shapes, bars, toTime, colors });
    this.host?.requestUpdate();
  }

  private y(price: number): number | null {
    return this.host?.series.priceToCoordinate(price) ?? null;
  }

  private xy(p: Point): [number, number] | null {
    const time = snapTime(this.bars, p.time);
    if (!this.host || time === null) return null;
    const x = this.host.chart.timeScale().timeToCoordinate(this.toTime(time));
    const y = this.y(p.price);
    return x === null || y === null ? null : [x, y];
  }

  /** Null when the drawing starts before the candles on this chart. */
  private geometry(d: Drawing): Geometry | null {
    const { width, height } = this;
    if (d.type === 'level') {
      const y = this.y(d.price);
      return y === null ? null : { lines: [[0, y, width, y]] };
    }
    const a = this.xy(d.a);
    if (d.type === 'fib') {
      const lines = fibLevels(d.a.price, d.b.price).map((l) => this.y(l.price)).flatMap((y): Line[] => (y === null ? [] : [[0, y, width, y]]));
      return { lines };
    }
    if (!a) return null;
    if (d.type === 'vline') return { lines: [[a[0], 0, a[0], height]] };
    if (d.type === 'hray') return { lines: [[a[0], a[1], width, a[1]]] };
    if (d.type === 'text') return { lines: [[a[0], a[1] - 6, a[0] + d.text.length * 7, a[1] - 6]], labels: [[d.text, a[0], a[1]]] };
    if (!('b' in d)) return null;
    const b = this.xy(d.b);
    if (!b) return null;
    const slope = (b[1] - a[1]) / (b[0] - a[0] || 1e-6);
    const at = (x: number) => a[1] + slope * (x - a[0]);
    const [left, right] = a[0] <= b[0] ? [a, b] : [b, a];
    if (d.type === 'ray') return { lines: [[left[0], left[1], width, at(width)]] };
    if (d.type === 'extended') return { lines: [[0, at(0), width, at(width)]] };
    if (d.type === 'rect') {
      return { lines: [[a[0], a[1], b[0], a[1]], [b[0], a[1], b[0], b[1]], [b[0], b[1], a[0], b[1]], [a[0], b[1], a[0], a[1]]], fill: [a, [b[0], a[1]], b, [a[0], b[1]]] };
    }
    if (d.type === 'ellipse') return { lines: [], ellipse: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2] };
    if (d.type === 'arrow') {
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const head = (turn: number): Line => [b[0], b[1], b[0] - 12 * Math.cos(angle + turn), b[1] - 12 * Math.sin(angle + turn)];
      return { lines: [[a[0], a[1], b[0], b[1]], head(0.45), head(-0.45)] };
    }
    if (d.type === 'channel') {
      const c = this.xy(d.c);
      if (!c) return null;
      const off = c[1] - at(c[0]);
      return {
        lines: [[a[0], a[1], b[0], b[1]], [a[0], a[1] + off, b[0], b[1] + off]],
        fill: [a, b, [b[0], b[1] + off], [a[0], a[1] + off]],
      };
    }
    if (d.type === 'fibext') {
      const c = this.xy(d.c);
      if (!c) return null;
      const lines: Line[] = [[a[0], a[1], b[0], b[1]], [b[0], b[1], c[0], c[1]]];
      const labels: [string, number, number][] = [];
      for (const level of extensionLevels(d.a.price, d.b.price, d.c.price)) {
        const y = this.y(level.price);
        if (y === null) continue;
        lines.push([c[0], y, width, y]);
        labels.push([String(level.ratio), c[0] + 4, y - 3]);
      }
      return { lines, labels };
    }
    return { lines: [[a[0], a[1], b[0], b[1]]] };
  }

  /** The newest drawing within `near` pixels of the point, as its place in the list; -1 if none. */
  hit(x: number, y: number, near: number): number {
    return this.shapes.findLastIndex((d) => {
      const g = this.geometry(d);
      if (!g) return false;
      if (g.ellipse) {
        const [cx, cy, rx, ry] = g.ellipse;
        const size = Math.hypot((x - cx) / (rx || 1), (y - cy) / (ry || 1));
        return Math.abs(size - 1) * Math.min(rx, ry) <= near;
      }
      return g.lines.some((line) => distanceToLine(x, y, ...line) <= near);
    });
  }

  paneViews() {
    return [{
      renderer: () => ({
        draw: (target: any) => target.useMediaCoordinateSpace(({ context: c, mediaSize }: any) => {
          Object.assign(this, { width: mediaSize.width, height: mediaSize.height });
          c.save();
          c.strokeStyle = this.colors.line;
          c.lineWidth = 2;
          c.font = '600 13px "IBM Plex Sans", sans-serif';
          for (const d of this.shapes) {
            // Level and Fibonacci lines are drawn by the chart itself, with their prices on the scale.
            if (d.type === 'level' || d.type === 'fib') continue;
            const g = this.geometry(d);
            if (!g) continue;
            c.fillStyle = this.colors.fill;
            if (g.fill) {
              c.beginPath();
              for (const [x, y] of g.fill) c.lineTo(x, y);
              c.fill();
            }
            if (g.ellipse) {
              c.beginPath();
              c.ellipse(...g.ellipse, 0, 0, Math.PI * 2);
              c.fill();
              c.stroke();
            }
            if (d.type !== 'text') {
              for (const [x1, y1, x2, y2] of g.lines) {
                c.beginPath();
                c.moveTo(x1, y1);
                c.lineTo(x2, y2);
                c.stroke();
              }
            }
            c.fillStyle = this.colors.text;
            for (const [text, x, y] of g.labels ?? []) c.fillText(text, x, y);
          }
          c.restore();
        }),
      }),
    }];
  }
}
