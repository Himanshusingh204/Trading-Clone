// Keeps the screen moving: new prices every few seconds and a countdown on each candle.
import { followHour } from '../../../shared/chartdata.ts';
import { secondsToClose } from '../../../shared/resample.ts';
import type { Candle } from '../../../shared/types.ts';
import { getLatest } from './api.ts';
import { tickCharts, tickCountdown } from '../chart/chart-area.ts';
import { refreshMarkets } from '../pages/markets.ts';
import { refreshWatchPrices } from '../panels/stock-list.ts';
import { drawQuote, moveQuote } from '../ui/quote.ts';
import { current, state } from './state.ts';

const PRICE_EVERY = 3;
const LIST_EVERY = 15;

/** Replaces candles that changed and adds new ones. */
function merge(bars: Candle[], newer: Candle[]) {
  for (const bar of newer) {
    const last = bars.at(-1);
    if (!last || bar.time > last.time) bars.push(bar);
    else if (bar.time === last.time) bars[bars.length - 1] = bar;
  }
}

let asking = false;

async function fetchPrice(arrived: () => void) {
  const data = current.data;
  // Binance pushes coin prices by itself (stream.ts).
  if (!data || asking || current.replay !== null || data.name.endsWith('(Binance)')) return;
  asking = true;
  try {
    const latest = await getLatest(data.symbol, state.source);
    // The symbol may have changed while the answer was on its way.
    if (current.data !== data) return;
    merge(data.five, latest.bars);
    followHour(data, data.market);
    moveQuote(data, latest.price ?? latest.bars.at(-1)?.close);
    data.quoteTime = latest.quoteTime ?? data.quoteTime;
    drawQuote(data);
    tickCharts(data);
    arrived();
  } catch {
    // The once-a-minute refresh reports failures; a missed tick needs no message.
  } finally {
    asking = false;
  }
}

/** `candleClosed` runs shortly after each 5-minute candle ends, so signals follow without waiting. */
export function startLive(candleClosed: () => void, arrived: () => void) {
  let seconds = 0;
  let left: number | null = null;
  setInterval(() => {
    if (document.hidden) return;
    seconds++;
    tickCountdown();
    const data = current.data;
    const now = data && current.live !== 'closed' ? secondsToClose(5, data.market, Math.floor(Date.now() / 1000)) : null;
    // The countdown jumping back up means a new candle has started.
    if (left !== null && now !== null && now > left) setTimeout(candleClosed, 3000);
    left = now;
    if (seconds % PRICE_EVERY === 0 && current.live !== 'closed') void fetchPrice(arrived);
    if (seconds % LIST_EVERY === 0) {
      refreshWatchPrices();
      refreshMarkets();
    }
  }, 1000);
}
