import type { ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts';
import { snapTime, type Drawing, type Point } from '../../shared/draw.ts';
import type { Candle } from '../../shared/types.ts';

/** Paints the hand-drawn shapes on top of the candles; they never change the price scale. */
export class Shapes implements ISeriesPrimitive<Time> {
  private host: SeriesAttachedParameter<Time> | null = null;
  private shapes: Drawing[] = [];
  private bars: Candle[] = [];
  private toTime: (time: number) => Time = (t) => t as Time;
  private colors = { line: '#888', fill: '#8882', text: '#888' };

  attached(host: SeriesAttachedParameter<Time>) {
    this.host = host;
  }

  set(shapes: Drawing[], bars: Candle[], toTime: (time: number) => Time, colors: Shapes['colors']) {
    Object.assign(this, { shapes, bars, toTime, colors });
    this.host?.requestUpdate();
  }

  private xy(p: Point): [number, number] | null {
    const time = snapTime(this.bars, p.time);
    if (!this.host || time === null) return null;
    const x = this.host.chart.timeScale().timeToCoordinate(this.toTime(time));
    const y = this.host.series.priceToCoordinate(p.price);
    return x === null || y === null ? null : [x, y];
  }

  paneViews() {
    return [{
      renderer: () => ({
        draw: (target: any) => target.useMediaCoordinateSpace(({ context: c, mediaSize }: any) => {
          c.save();
          c.strokeStyle = this.colors.line;
          c.lineWidth = 2;
          c.font = '600 13px "IBM Plex Sans", sans-serif';
          const line = (x1: number, y1: number, x2: number, y2: number) => {
            c.beginPath();
            c.moveTo(x1, y1);
            c.lineTo(x2, y2);
            c.stroke();
          };
          for (const d of this.shapes) {
            if (d.type === 'level' || d.type === 'fib') continue;
            const a = this.xy(d.a);
            if (!a) continue;
            if (d.type === 'vline') line(a[0], 0, a[0], mediaSize.height);
            else if (d.type === 'text') {
              c.fillStyle = this.colors.text;
              c.fillText(d.text, a[0], a[1]);
            } else {
              const b = this.xy(d.b);
              if (!b) continue;
              if (d.type === 'rect') {
                c.fillStyle = this.colors.fill;
                c.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
                c.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
              } else if (d.type === 'ray' && b[0] !== a[0]) {
                // Carry on past the second point to the edge of the chart.
                const [from, to] = a[0] < b[0] ? [a, b] : [b, a];
                const slope = (to[1] - from[1]) / (to[0] - from[0]);
                line(from[0], from[1], mediaSize.width, from[1] + slope * (mediaSize.width - from[0]));
              } else line(a[0], a[1], b[0], b[1]);
            }
          }
          c.restore();
        }),
      }),
    }];
  }
}
