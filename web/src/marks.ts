// Draws what the app itself found: Smart Money zones, breaks of structure, and the risk and target boxes of one trade.
import type { AutoscaleInfo, ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts';

/** Text drawn on the chart follows the Text size setting. */
export const textScale = () => Number(getComputedStyle(document.documentElement).getPropertyValue('--text')) || 1;

/** A box when the two prices differ and `box` is set, otherwise a line. Times must be candle times of this chart. */
export interface Mark {
  from: number;
  /** Null runs on to the right edge. */
  to: number | null;
  y1: number;
  y2: number;
  color: string;
  label?: string;
  box?: boolean;
  dash?: boolean;
  /** Moves the label this many pixels from the start of its line. Negative is up. */
  shift?: number;
  /** Finished zones stay visible, but quietly. */
  faint?: boolean;
}

export class Marks implements ISeriesPrimitive<Time> {
  private host: SeriesAttachedParameter<Time> | null = null;
  private marks: Mark[] = [];
  private toTime: (time: number) => Time = (t) => t as Time;
  /** Prices that must stay on screen while the candle at this index or later is visible. */
  private keep: { prices: number[]; from: number; to: number } | null = null;

  attached(host: SeriesAttachedParameter<Time>) {
    this.host = host;
  }

  set(marks: Mark[], toTime: (time: number) => Time, keep: { prices: number[]; from: number; to: number } | null) {
    Object.assign(this, { marks, toTime, keep });
    this.host?.requestUpdate();
  }

  /** Levels are useless when they sit outside the picture, so the price scale makes room for them. */
  autoscaleInfo(start: number, end: number): AutoscaleInfo | null {
    const { keep } = this;
    if (!keep || end < keep.from || start > keep.to) return null;
    return { priceRange: { minValue: Math.min(...keep.prices), maxValue: Math.max(...keep.prices) } };
  }

  paneViews() {
    return [{
      zOrder: () => 'bottom' as const,
      renderer: () => ({
        draw: (target: any) => target.useMediaCoordinateSpace(({ context: c, mediaSize }: any) => {
          const { host } = this;
          if (!host) return;
          const x = (time: number) => host.chart.timeScale().timeToCoordinate(this.toTime(time));
          const y = (price: number) => host.series.priceToCoordinate(price);
          c.save();
          c.font = `600 ${12 * textScale()}px "IBM Plex Sans", sans-serif`;
          const labels: { text: string; x: number; y: number; color: string }[] = [];
          for (const m of this.marks) {
            const x1 = x(m.from);
            const x2 = m.to === null ? mediaSize.width : x(m.to);
            const y1 = y(m.y1);
            const y2 = y(m.y2);
            if (x1 === null || x2 === null || y1 === null || y2 === null || x2 < 0 || x1 > mediaSize.width) continue;
            c.globalAlpha = m.faint ? 0.45 : 1;
            c.strokeStyle = m.color;
            c.lineWidth = m.box ? 1 : 1.5;
            c.setLineDash(m.dash ? [4, 3] : []);
            if (m.box) {
              const top = Math.min(y1, y2);
              const height = Math.max(Math.abs(y2 - y1), 2);
              const width = Math.max(x2 - x1, 2);
              c.fillStyle = m.color + (m.faint ? '1c' : '2e');
              c.fillRect(x1, top, width, height);
              c.strokeRect(x1, top, width, height);
            } else {
              c.beginPath();
              c.moveTo(x1, y1);
              c.lineTo(x2, y2);
              c.stroke();
            }
            if (m.label) labels.push({ text: m.label, x: Math.max(x1, 0) + 4, y: m.box ? Math.min(y1, y2) + 12 : y1 + (m.shift ?? -4), color: m.color });
          }
          // The newest label wins where two would overlap.
          c.globalAlpha = 1;
          const taken: [left: number, right: number, y: number][] = [];
          for (const l of labels.reverse()) {
            const right = l.x + c.measureText(l.text).width;
            if (taken.some(([a, b, y]) => l.x < b + 4 && right > a - 4 && Math.abs(l.y - y) < 13)) continue;
            taken.push([l.x, right, l.y]);
            c.fillStyle = l.color;
            c.fillText(l.text, l.x, l.y);
          }
          c.restore();
        }),
      }),
    }];
  }
}
