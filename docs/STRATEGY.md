# How the signals work

**Look higher, enter lower:** 4h and 1h give the direction, 15m gives the entry. Every page uses the same
engine, so the strip, Signal, SMC, stock list, Planner and Past test cannot disagree.

| File | Job |
|---|---|
| `shared/strategy.ts` | Timeframes, indicator score, position size |
| `shared/bias.ts` | 4h and 1h direction, sideways check |
| `shared/smc.ts` | Order block, fair value gap and liquidity sweep entries |
| `shared/reversal.ts` | Trend reversal entries |
| `shared/explain.ts` | Puts the reasons for a trade into words |
| `shared/signal.ts` | Puts them together: live call, levels, back-test |
| `shared/backtest.ts` | Fills, stops, targets, totals |

## 1. Candles
Only two series are fetched: 5m and 60m. 10m, 15m and 30m are built from 5m; 4h from 60m.
Buckets start at the exchange open (NSE 09:15, US 09:30), so NSE "4h" is 09:15-13:15 and 13:15-15:30,
and US is 09:30-13:30 and 13:30-16:00. A candle is used **only after it closes**, so signals do not repaint.

## 2. Five votes per timeframe
| Check | +1 | -1 |
|---|---|---|
| EMA 20 vs EMA 50 | 20 above 50 | 20 below 50 |
| Price vs EMA 200 | above | below |
| Supertrend (10, 3) | up | down |
| MACD (12, 26, 9) histogram | positive | negative |
| RSI 14 | above 55 | below 45 |

Score = sum / 5 × 100, from -100 to +100. A check without enough history votes 0.

## 3. Direction (4h and 1h)
A timeframe points up when its last **break of structure** was upward (a close beyond a swing high, with
3 candles on each side making a swing) **and** its score is +40 or more. Down is the mirror image.

- 4h and 1h must both point the same way. Otherwise: **Wait**.
- **Sideways check:** over the last 20 one-hour candles, net movement divided by total movement must be at
  least 20%. Below that the market is going back and forth: **no entry**.

## 4. Entry (15m)
In the allowed direction only, on a closed 15m candle:

| Rule | Entry |
|---|---|
| Order block | Price returns to the last opposite candle before a break of structure and closes with the trend |
| Fair value gap | Price returns to the gap left by a fast move and closes with the trend |
| Liquidity sweep | Price pokes beyond a swing point and closes back inside |

"All SMC rules" takes whichever comes first. The rule picked in the strip or the SMC tab applies everywhere.

### Trend reversal (a separate rule)
It looks for the end of a move, so it skips the direction and sideways checks of section 3. "All SMC rules" does not
include it. On closed 15m candles, for a turn up (a turn down is the mirror image):

1. Price pokes below a swing low and the candle closes back above it.
2. The tip is the lowest price of the last 60 candles.
3. RSI at the tip is 35 or less.
4. Within 16 candles, a candle closes above the last swing high while structure pointed down (CHoCH). That close is the entry.

Stop: just beyond the tip, and at least half an average candle away. Fee check and exits are the same as for the other rules.
The reversal drawn on the chart starts at the tip but appears only once step 4 has happened.

**Fee check:** the entry is skipped when round-trip costs would use more than 15% of the risk.

## 5. Stop, targets and size
- Stop: just beyond the block, gap or poke, and at least half an average candle away.
- **Exit plan**, chosen in Settings and used on every page:
  - **Close half early** (default): at 0.5R close half and move the stop to the entry price; the rest aims for
    3R (1:3). If both are reached the trade makes 1.75R. With one share, only the stop moves.
  - **Hold for 1:3:** keep the whole position and the original stop until 3R.
- Intraday only: no new trade on the last bar, and everything closes at the end of the day.
- Position size: `qty = min(capital × risk% / |entry - stop|, capital / entry)`, rounded down. No leverage.
- Support and resistance: lowest low and highest high of the last 40 closed 15m bars.

## Live or not
A verdict is actionable only inside exchange hours with a 5m bar at most 20 minutes old (one 15m candle plus the 5m bar itself); otherwise the
screen says **Market closed** or **Data is old**. A signal whose price has moved more than 0.25R from the entry
becomes **Wait** (`unlessLate` in `shared/signal.ts`). Candles are scored only up to the provider's latest
quote time, so a delayed feed cannot pass off a half-formed candle as finished.

## Paper trading
Same fill rules as the backtest, on 5m candles: next candle's open, stop first, target, square-off at
the session end, and the exit plan that was chosen when the trade was added. New trades are refused by the rules in `shared/risk.ts`: one per symbol, 3 open
at most, 1.5% of the capital at risk at once, one per sector in the same direction (all coins are one sector), -2R in a day and -5R in a
week. Losses on open trades count; gains on open trades do not. The journal lives in this browser only; a trade left unopened for over 60 days cannot be settled.

## 6. Backtest
Every closed 15m bar is scored with only the data that had closed by then. Fills are pessimistic:
next bar's open, stop assumed first if a bar touches both, gaps fill at the open, round-trip cost
deducted from every trade. Tests check that adding future data never changes past trades, and that the live
call equals the back-test at the moment of entry.

### How the numbers were chosen (1 Jan 2027)
52 symbols over 60 days and 4 coins over 400 days. Filters were compared on the earlier 65% of each and then
checked on the later 35%.

| Later 35% only | Winners | Average per trade |
|---|---|---|
| 60 days, without the checks | 49% | -0.23R |
| 60 days, with the checks | 62% | -0.11R |
| 400 days of coins, without | 55% | -0.16R |
| 400 days of coins, with | 67% | +0.03R |

The checks help in both, but neither result is clearly above zero. The later part has now been looked at, so
any further tuning needs new data. Coin fees on a real exchange can be higher than the 0.05% used.

### How the reversal rule was chosen and tested (1 Jan 2027)
Eight versions were written down first and compared on the earlier 65% of the data. All were near zero or below; the one
above was the least bad on stocks. It was then run once on symbols that had not been used for anything before.

| Data | Trades | Close half early | Hold for 1:3 |
|---|---|---|---|
| 60 days, 52 symbols (used to choose) | 176 | 61% winners, +0.00R | 51%, +0.08R |
| 400 days, 4 coins (used to choose) | 201 | 64%, -0.04R | 44%, -0.08R |
| **60 days, 33 new symbols** | 120 | **52%, -0.11R** | **47%, -0.12R** |
| **400 days, 5 new coins** | 231 | **65%, +0.03R** | **45%, +0.05R** |

On new stocks it lost by more than the margin of error (±0.09R); on new coins the gain is smaller than it (±0.09R).
It is there for studying turns, not for trading them.

### What the chart draws
The arrows and squares are the back-test's own trades (`analyze().trades`), so the chart and Past test cannot
disagree. The zones and breaks come from `picture()` in `shared/smc.ts`, which runs the same rules on whichever
timeframe is open, using finished candles only. A test checks that later candles never change what was drawn.

### The long test
`server/recorder.ts` runs the frozen rule (`FROZEN` in `shared/proof.ts`) on the NIFTY 50 once a day after the close, while
the app runs on your computer, and appends finished trades to `records/long-test.json`. Only trades from after the start
count, and a recorded trade is never changed. `judge()` works out the margin (trades of one day are treated as related) and
four gates: above zero after costs, still so with costs 50% higher, not one lucky patch, and never 30R below its best.
The fifth gate, following the plan in 90 of 100 practice trades, is about you and is shown under Look back.
Changing the rule, costs or list needs a new `version`, which starts a new test and keeps the old file.

## More winners or more per trade
Same entry rules, whole period, three exit plans. Trade counts differ a little because one trade at a time is
held, and a longer hold can skip the next entry:

| Exit | 60 days, 52 symbols | 400 days, 4 coins |
|---|---|---|
| **Close half early** (default) | 63% winners, -0.05R | 66% winners, -0.02R |
| Stop to entry at 1R, all to 3R (not offered) | 34% winners, +0.05R | 23% winners, +0.01R |
| **Hold for 1:3** | 42% winners, +0.08R | 34% winners, +0.06R |

The differences in R are within the margin of error, but they point the same way: closing half early buys
a higher win rate and gives up some profit. Past test shows both plans side by side on any symbol or list.
The plans are defined once, in `EXITS` in `shared/signal.ts`.

**Limits:** about 60 days of history; one symbol at a time; no liquidity or circuit-limit modelling;
index symbols such as `^NSEI` cannot be bought directly (real trades use futures, options or ETFs, with
different costs). Do not tune the numbers until one symbol looks good: that is curve-fitting.

## A sensible routine (discipline, not advice)
| Do | Do not |
|---|---|
| Decide stop and size before entering | Move a stop further away |
| Risk 0.5% per trade while testing | Add to a losing position |
| Skip when 4h and 1h disagree or the market is sideways | Trade because you are bored or want to recover a loss |
| Paper-trade for some months first | Use borrowed money or F&O while learning |
| Write down why you entered | Act on stale or delayed prices |
