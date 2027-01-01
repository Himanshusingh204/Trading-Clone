// Says in plain words why a back-tested trade was taken, why its stop was there and how it ended.
import type { Trade } from './backtest.ts';
import { MIN_MOVEMENT, TREND_SCORE } from './bias.ts';
import { LOOKBACK, STRETCHED } from './reversal.ts';

export interface Reasons { entry: string[]; stop: string; end: string }

/** What the stop sits behind, for each rule. */
const BEHIND = { ob: 'the order block', fvg: 'the gap', sweep: 'the tip of the poke', reversal: 'the tip of the poke' } as const;

/** `price` formats a price the way the page shows it. */
export function explain(t: Trade, price: (value: number) => string): Reasons {
  const { why, rule } = t;
  const buy = t.side === 'long';
  const way = buy ? 'up' : 'down';
  const entry: string[] = [];

  if (why && rule) {
    const { level, trend } = why;
    const zone = `${price(level.low)} – ${price(level.high)}`;
    const poked = buy ? `dipped below the swing low at ${price(level.low)}` : `poked above the swing high at ${price(level.low)}`;
    const back = buy ? 'back above it' : 'back below it';
    if (rule === 'reversal') {
      entry.push(
        `Price ${poked}, where many stops sit, and closed ${back}. It was the ${buy ? 'lowest' : 'highest'} price of the last ${LOOKBACK} candles.`,
        `RSI was ${Math.round(why.rsi!)} (${buy ? `${STRETCHED} or less` : `${100 - STRETCHED} or more`} is needed), so the ${buy ? 'fall' : 'rise'} was stretched.`,
        `Then a 15m candle closed ${buy ? 'above the last swing high' : 'below the last swing low'} at ${price(why.broke!)}. This change of character is the sign that direction may be turning ${way}.`,
      );
      if (trend) entry.push(`The 4h score was ${Math.round(trend.h4)} and the 1h score ${Math.round(trend.h1)}. This rule does not need them to agree, so it can go against the bigger trend.`);
    } else {
      if (trend) {
        entry.push(
          `4h and 1h both pointed ${way} (scores ${Math.round(trend.h4)} and ${Math.round(trend.h1)}, at least ${buy ? '' : '-'}${TREND_SCORE} is needed), so only a ${buy ? 'Buy' : 'Sell'} was allowed.`,
          `The market was not sideways: one-way movement on 1h was ${Math.round(trend.movement * 100)}%, and ${MIN_MOVEMENT * 100}% is needed.`,
        );
      }
      entry.push(rule === 'sweep' ? `Price ${poked}, where many stops sit, and the same candle closed ${back}.`
        : rule === 'ob' ? `Price came back to the order block at ${zone} and a 15m candle closed ${way}. The block is the last ${buy ? 'down' : 'up'} candle before price broke ${buy ? 'higher' : 'lower'}.`
        : `Price came back into the gap a fast move had left at ${zone}, and a 15m candle closed ${way}.`);
    }
    entry.push(`So it ${buy ? 'bought' : 'sold'} when the next candle opened, at ${price(t.entry)}.`);
  }

  const risk = Math.abs(t.entry - t.stop);
  const stop = `The stop was at ${price(t.stop)}, ${((risk / t.entry) * 100).toFixed(2)}% away${why && rule ? `, behind ${BEHIND[rule]}` : ''}. If price got there, the idea was wrong.`
    + (why ? ` Fees were ${Math.round(why.costShare * 100)}% of this risk.` : '');

  const candles = Math.round((t.exitTime - t.entryTime) / 900) + 1;
  const after = candles === 1 ? 'in the first candle' : `after ${candles} candles`;
  const half = t.first ? `Half was closed at ${price(t.first.price)}, half the risk in profit, and the stop moved to the entry price. ` : '';
  const gapped = Math.abs(t.exit - t.entry) > risk * 1.001;
  const end = {
    target: `${half}Price reached the final target at ${price(t.target)} ${after}: three times the risk.`,
    'half, then entry': `${half}Then price came back and the rest closed at the entry price.${t.r <= 0 ? ' Fees turned the small gain into a loss.' : ''}`,
    breakeven: 'The stop had moved to the entry price, and price came back to it.',
    stop: `Price went the wrong way and hit the stop ${after}.${gapped ? ' It opened beyond the stop, so the loss was bigger than planned.' : ''}`,
    'day end': `${half}The final target was not reached, so ${half ? 'the rest' : 'it'} closed at the end of the day at ${price(t.exit)}. No trade is held overnight.`,
    'end of data': `${half}This trade is still open. The result is at the latest price.`,
  }[t.reason];
  return { entry, stop, end };
}
