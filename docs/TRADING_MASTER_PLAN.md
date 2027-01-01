# Trading master plan

**Approved on 1 Jan 2027, and the long test has started.** All five recommendations in section 9 apply.

Written 1 Jan 2027, from the viewpoint of a senior trader reviewing Sangam and its results.
It is a plan for testing and discipline. It is not financial advice: the author is an AI, not a licensed adviser.

**R** is the amount you risk on one trade. If you risk ₹500, then +1R is ₹500 won and -1R is ₹500 lost.
**Edge** means the rule makes money on average after all costs.

## 1. Verdict

**Do not trade this with real money now.** The app is good at showing, explaining and recording trades.
The entry rules have not shown an edge. More indicators will not fix that; better evidence and stricter risk rules might.

| Area | Where it stands | Grade |
|---|---|---|
| Explaining trades, back-test, charts | Works, honest fills, every trade has a reason | Good |
| Risk on one trade | Stop and size are set before the entry | Good |
| Entry rules | About zero or below after costs | Not proven |
| Risk across all trades together | The app refuses practice trades beyond the limits in section 4 | Good |
| Live price quality | Can be delayed; the app shows its time and drops late signals | Fair |
| Proof | The app now asks for 100 paper trades, which is still no proof | Must improve |

## 2. What the numbers say

Rule: "All SMC rules", costs as set in the app. "New" symbols were not used to choose the rules.
The ± is a 95% margin, widened because trades on the same day often win or lose together.

| Data | Close half early | Hold for 1:3 |
|---|---|---|
| 52 symbols, 60 days (used to choose) | 63% won, -0.05R ±0.08 | 42% won, +0.08R ±0.16 |
| 4 coins, 400 days (used to choose) | 66% won, -0.02R ±0.06 | 34% won, +0.06R ±0.13 |
| **33 new symbols, 60 days** | **62% won, -0.05R ±0.10** | **42% won, -0.01R ±0.14** |
| **5 new coins, 400 days** | **62% won, -0.10R ±0.06** | **30% won, -0.02R ±0.12** |

Limits: the new symbols cover the same dates as the old ones, and three of the five new coins were in the 60-day set.

What a senior trader reads from this:

1. **The small profit of "Hold for 1:3" disappeared on new data.** The app used to say "slightly above zero"; it now says it came out close to zero.
2. **"Close half early" clearly lost money on the new coins.** A 62% win rate did not help.
3. **Costs take about 0.08R per trade.** Without any costs, the results were still close to zero (-0.02R to +0.06R for "Close half early").
4. **Late entries were worse in every set.** Entering 15 minutes late moved "Close half early" on stocks from -0.05R to -0.11R.
   This test kept trades the fee check might now skip, so the true effect may be smaller.
5. **Signals come in groups.** On one day the 52 symbols gave 36 trades, and the worst day lost 9R.
   Taking them all at 1% risk would have cost about 9% of the account in a day.

### About the 70-80% accuracy goal
Win rate alone says nothing about profit. What matters is the win rate compared with the size of the wins:

| Target | Winners needed to break even, after 0.08R costs |
|---|---|
| 0.5R | 72% |
| 1R | 54% |
| 2R | 36% |
| 3R (1:3) | 27% |

A small target can give 75% winners and still earn almost nothing.
**Proposed new goal: average result per trade above zero after costs, with the margin of error also above zero.**

## 3. The rule being tested (frozen)

Nothing in this table changes during the test. Any change starts a new test with new data.

| Step | Rule |
|---|---|
| Direction | 4h and 1h point the same way |
| Market state | Not sideways (at least 20% one-way movement) |
| Entry | Order block, fair value gap or liquidity sweep on a closed 15m candle |
| Stop | Beyond the entry level, at least half an average candle away |
| Costs | Skip if costs use more than 15% of the risk |
| Main exit to judge | **Hold for 1:3**: it did better than "Close half early" in all four data sets |
| Second exit to record | Close half early |
| End of day | Everything closes at the last 15m candle that really traded. From Aug to Dec 2026 NSE set its closing price in an auction from 15:15, so those frozen candles are not used |
| Trend reversal | For study only. It lost 0.11R per trade on new stocks |

**Markets, in order:**
1. Large Indian stocks (NIFTY 50). Shares only, no futures or options.
2. Large US stocks, as a second check.
3. Coins for practice only. They tested worst, and if you pay tax in India, 1% is deducted when you sell above a yearly limit,
   gains are taxed at 30%, and losses cannot be set off.

## 4. Risk rules

These matter more than the entry. Practise with them from the first paper trade.

| Limit | Rule | In the app today? |
|---|---|---|
| Risk per trade | 0.5% of capital while testing | You can set it; the default is 1%, the most is 2% |
| Open trades | 3 at most | No |
| Total open risk | 1.5% at most | No |
| Similar trades | 1 per sector in the same direction; coins count as one sector | No |
| Bad day | Stop at -2R | Yes, but it does not count losses on trades still open |
| Bad week | Stop at -5R | No |
| Moving a stop | Never further away | Yes, in paper trades |
| Averaging down, borrowed money, F&O | Never | Not offered |

**How bad can luck get?** I drew 100 trades at random, 20,000 times, for a rule with no edge at all:

| Over 100 trades | Close half early | Hold for 1:3 |
|---|---|---|
| Typical fall from the peak | 9R | 16R |
| Bad case (1 in 20) | 18R | 33R |
| Typical longest losing run | 4 | 9 |
| Ends above +10R **by luck** | 12% | 26% |

So at 1% risk, "Hold for 1:3" can fall by about a third of the account by bad luck alone. At 0.5% it is about half of that.
It also shows why a good first 100 trades proves little.

**Pause points for "Hold for 1:3":** review at -15R, stop the test at -30R.

## 5. How much proof is enough

| Trades | Margin, Close half early | Margin, Hold for 1:3 |
|---|---|---|
| 30 (the app's old advice) | ±0.30R | ±0.56R |
| 100 | ±0.16R | ±0.31R |
| 200 | ±0.12R | ±0.22R |

To confirm an edge of +0.10R you need about 550 trades with "Close half early" or 1,900 with "Hold for 1:3".
Nobody can do that by hand, so split the work:

- **The app tests the rule.** It runs the frozen rule over a fixed list of stocks, using only candles from after the start date.
- **You test yourself.** 100 paper trades show whether you follow the plan. They cannot prove the rule.

## 6. The plan

| Phase | What happens | How long | Done when |
|---|---|---|---|
| **1. Fix the truth** | Correct the app's claims, costs and price-age checks (section 7, A) | Build work | Tests pass; every number matches section 2 |
| **2. Start the test** | Freeze the rule and stock list; build the recorder (section 7, B) | Build work | The first new trades are recorded |
| **3. Collect** | The app records; you make 100 paper trades with the risk rules | About 6 months | 125 trading days recorded and 100 paper trades closed |
| **4. Decide** | Compare the result with the gates below | One review | Written decision: keep, change or drop |
| **5. Only if all gates pass** | You decide about real money, ideally after speaking to a SEBI-registered adviser | Your choice | Not part of this plan |

Six months on about 50 stocks can confirm an edge of roughly +0.11R or more. A smaller one would stay "not proven".

**Gates for phase 4. All must pass:**

| # | Gate | Pass |
|---|---|---|
| 1 | Average per trade, after costs | Above zero even after subtracting the margin |
| 2 | Same test with costs 50% higher | Average still above zero |
| 3 | Not one lucky patch | Both halves of the period above zero, and still above zero without the 5 best days |
| 4 | Fall from the peak | Less than 30R, counting only the trades the risk rules allow |
| 5 | Your discipline | At least 90 of 100 paper trades followed every rule |

**If gate 1 fails, drop the rule.** Do not adjust it until it passes. Dropping a losing rule without losing money is a good result.

## 7. Work on the app

**A. Fix the truth (do first)**
1. Done: the exit plans now quote the results on new data, and the advice is 100 trades, not 30.
2. Done: show the margins from section 5 next to your own result.
3. Partly done: the time of the price is shown beside Buy and Sell. The real delay of each source is not measured yet.
4. Done: a signal is not ready if its price is more than one candle old, or has moved more than 0.25R.
5. Done: realistic costs, India 0.15%, US 0.05%, coins 0.20% for a round trip.

**B. Measure properly**
1. Done: a recorder that runs the frozen rule on new candles and saves the trades. It works by itself while the app is on. Run it at least once a month, because Yahoo keeps only 60 days of 5m candles.
2. Done, on Practice: the running result, its margin and the gates.

**C. Protect the account**
1. Done: limits for open trades, total open risk, sector and week, with the reason shown when a paper trade is refused.
2. Done: count open losses in the daily stop.

**D. Review better**
1. Done: "Did I follow the plan?", the mistake type, and the result of each mistake. Not yet: results by rule.
2. Done: a weekly look back.
3. Not started: warnings for company results days and large announcements, if a free and permitted source exists.

**Not planned:** more indicators, tuning for a higher win rate, automatic orders, futures and options, paid signals.

### Why India needs 0.15%
Charges at ₹20 per order, before slippage (the difference between the expected and the real price):

| Size of trade | Charges for buy and sell | Share |
|---|---|---|
| ₹20,000 | ₹54 | 0.27% |
| ₹50,000 | ₹65 | 0.13% |
| ₹1,00,000 | ₹83 | 0.08% |

Small trades pay much more. Some brokers charge less on small orders, so check yours.

## 8. Daily routine

| When | Do |
|---|---|
| Before the open | Check holidays, company results and big announcements. Skip those stocks today |
| First 15 minutes | Watch only |
| During the day | Take a signal only if every check passes and the risk limits allow it |
| At entry | Write the reason, entry, stop, target and size. Then leave the stop alone |
| After -2R | Close the app for the day |
| After the close | Mark each trade: followed the plan, yes or no |
| Weekend, 20 minutes | Read every trade that broke a rule, and choose one habit to fix |

The first two rows are judgement, not tested rules. The recorder ignores them, so the test stays clean.

## 9. Decisions for you

| # | Question | My recommendation |
|---|---|---|
| 1 | Change the goal from "70-80% winners" to "above zero after costs"? | Yes |
| 2 | Judge the rule on "Hold for 1:3"? | Yes, but expect 6 or 7 losses in every 10 trades |
| 3 | Which market first? | Large Indian stocks, shares only |
| 4 | Accept 6 months of testing without real money? | Yes |
| 5 | Drop the rule if gate 1 fails? | Yes, and agree to it now |

## 10. Why this caution

- SEBI found that [7 out of 10 people](https://www.sebi.gov.in/media-and-notifications/press-releases/jul-2024/sebi-study-finds-that-7-out-of-10-individual-intraday-traders-in-equity-cash-segment-make-losses_84948.html) trading shares intraday lost money in 2022-23.
  Among those with more than 500 trades a year it was [80%](https://www.taxscan.in/7-out-of-10-individual-intraday-traders-in-equity-cash-segment-make-losses-says-sebi/422657).
- In futures and options, [91%](https://www.business-standard.com/markets/capital-market-news/sebi-sees-dip-in-derivatives-turnover-91-of-retail-traders-lose-money-in-fy25-125070800660_1.html) lost money in 2024-25.
- India's coin tax rules [did not change](https://decrypt.co/356601) in the 2026 budget.
- Intraday charges: [Dhan's guide](https://dhan.co/blog/intraday-trading/intraday-trading-charges/) and [Angel One](https://www.angelone.in/pricing). Check your own broker's list.
