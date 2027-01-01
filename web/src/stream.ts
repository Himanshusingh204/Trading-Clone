import { followHour } from '../../shared/chartdata.ts';
import type { SymbolData } from '../../shared/types.ts';
import { moveQuote } from './quote.ts';

let socket: WebSocket | null = null;

/** Coins only: Binance pushes every trade, so the newest candle moves without waiting for a refresh. */
export function stream(current: () => SymbolData | null, paused: () => boolean, updated: (data: SymbolData) => void) {
  const pairOf = (d: SymbolData | null) => (d?.name.endsWith('(Binance)') ? `${d.symbol.slice(0, -4)}usdt`.toLowerCase() : '');
  const pair = pairOf(current());
  if (socket?.url.includes(`/${pair}@`) && socket.readyState <= 1) return;
  socket?.close();
  socket = null;
  if (!pair) return;
  let last = 0;
  socket = new WebSocket(`wss://data-stream.binance.vision/ws/${pair}@kline_5m`);
  socket.onmessage = (event) => {
    const k = JSON.parse(event.data).k;
    const data = current();
    if (!k || !data || pairOf(data) !== pair || paused() || Date.now() - last < 1000) return;
    last = Date.now();
    const bar = { time: k.t / 1000, open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v };
    if (data.five.at(-1)?.time === bar.time) data.five[data.five.length - 1] = bar;
    else data.five.push(bar);
    followHour(data, data.market);
    moveQuote(data, bar.close);
    updated(data);
  };
}
