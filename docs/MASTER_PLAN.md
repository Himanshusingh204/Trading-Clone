# Sangam master plan

Written 30 Dec 2026. Read this first when picking the project up again.

## Where we are
Six timeframes, plan, backtest, AI coach, watchlist scanner, paper-trade journal, market-closed
guard, desktop and phone layouts. 32 tests.
Run `npm start`. Design and decisions: `PLAN.md`, `ARCHITECTURE.md`.

## The honest problem
The signal rule has **no proven edge** (63-66% winners, but about zero per trade after costs; see README).
So the priority is not more indicators. It is: never mislead, and help the user learn without losing money.

## Priorities
| Phase | Goal | Work | Done when |
|---|---|---|---|
| 1. Trust | Never show a setup as actionable when it is not | Use the provider's quote time so a delayed, half-formed candle is not scored; show "Market closed / data old" instead of Buy or Sell | tests pass, seen in browser |
| 2. Practise | Learn with paper trades | Paper-trade a plan, settle it with the backtest's fill rules, journal with stats and a daily loss stop | same |
| 3. Find | See which symbols have a setup | Verdict on every watchlist row | same |
| 4. Verify with user | Things that need you | AI login, try on a real phone (`npm run lan`), first git commit | you confirm |
| 5. Evidence | Decide whether the rule is worth anything | After 30+ paper trades compare with the backtest; test changes on one period and confirm on a later one; drop the rule if it still loses | written result |
| 6. Later | Only if phase 5 is promising | India broker data API, holiday calendar, alerts, installable native app | - |

## Finish list (gap check against the first request)
| # | Gap | Work | Done when |
|---|---|---|---|
| F1 | A beginner gets no explanation inside the app | "?" button: how to use it and what each term means, in Hinglish | seen on desktop and phone |
| F2 | The AI report screen has never been shown | Run it in the browser with a stand-in answer (no paid call) | screenshot checked |
| F3 | Phone mode has never been run | Start `npm run lan`, call it with and without the key | wrong key refused |
| F4 | A second start crashes with a stack trace; `start.bat` without Node is cryptic | Plain messages | both seen |
| F5 | iPhone home screen has no icon | PNG touch icon | served |

## Round 2 (30 Dec 2026): "things are broken, make it free, connect other apps"
- [x] Index names, bare tickers and company names search correctly; a failed search keeps the chart
- [x] Crypto refused instead of being read with US market hours
- [x] Free AI: Gemini or local Ollama (tested with stand-in answers; no real key or model tried yet)
- [x] TradingView link, journal CSV export
- [ ] Broker connection (data only): needs the user's choice of broker and their account

## Round 3 (30 Dec 2026): simpler screen, TradingView-style tools
- [x] Watchlist left, one chart, one Signal card; timeframe buttons show direction
- [x] Drawing tools, replay, date ranges, D/W, chart styles, Bollinger/VWAP/MACD
- [x] Planner page, price alerts, ready AI prompts
- [ ] Not built: brush, emoji, chart patterns, compare symbols, news, custom scripts, alerts while closed

## Round 4 (30 Dec 2026): "many things not working, only a few stocks"
- [x] Toolbar fell off short laptop screens: now one row that wraps
- [x] A quick second click was swallowed while drawing
- [x] Ready stock lists with live prices, scan on demand, suggestions while typing
- [x] Guard: warns when the rule lost on that stock or has too little history; sizing capped at 2% risk

## Round 5 (1 Jan 2027): easier on a phone, AI plan, HTTPS
- [x] Bigger touch targets, one-row chart tools, "what to do now" under Wait, break-even and checklist in the Planner
- [x] AI plan from the Signal tab, its prices checked against the real price (no real AI call made yet)
- [x] HTTPS with a certificate (tested with a temporary one); Tailscale name support (not tried with Tailscale)

## Round 6 (1 Jan 2027): broker data and TradingView
- [x] Upstox and Fyers read-only candles (tested with stand-in replies only; no real token yet). Fyers history host not confirmed in the docs read.
- [x] Official TradingView widget (BSE daily for Indian stocks, no NSE indices), hollow and baseline charts, heat tint on lists
- [ ] Live tick streaming (broker WebSocket): after a real token works
- [ ] Not built from TradingView's feature list: compare symbols, screener filters, Renko and similar, scripting, fundamentals, options, news, calendars

## Round 7 (1 Jan 2027): more markets, toasts, screen sizes
- [x] Crypto, gold, silver, oil (Yahoo, delayed or unofficial); more Indian stock lists
- [x] Toasts, notifications through a service worker, signal-change alert; what-if planner
- [x] Layout checked from 320px to 1920px in headless Edge; real phones not tried
- [ ] Forex, crypto live ticks

## Round 8 (1 Jan 2027): AI by default, live coins, install
- [x] AI through the local claude command when no key is set (one real call worked)
- [x] Coin candles and live ticks from Binance; compare symbols; Buy/Sell filter; installable icons
- [ ] Not built: Renko and similar, scripting, fundamentals, options chain, news, calendars (need licensed data)

## Round 9 (1 Jan 2027): ideas from open-source projects
- [x] Four-strategy comparison with a 70/30 split, Stochastic, ADX, Donchian, candle shapes (own code; ideas from indicatorts and freqtrade)
- [ ] Next candidates: parameter search on the earlier part only, CCI, OBV, Ichimoku, journal import

## Round 10 (1 Jan 2027): senior plan, steps done without the user
- [x] Backup and restore, AI daily limit, demo data blocked, price source and time shown, Practice / AI / Help pages redone
- [ ] Waiting for the user: two days of real use, Upstox token, Tailscale sign-in
- [x] Browser smoke test (npm run e2e), main.ts partly split, NSE 2027 holidays (from Zerodha; check against the NSE circular)
- [ ] Still open: split main.ts further, GitHub backup (needs the user)
- [x] NYSE 2027 holidays (from nyse.com); early-close days not modelled

## Not doing
Scraping TradingView or other sites against their terms.
Real order placement, selling or sharing signals, more indicators to improve a backtest number.

## Rules for any change
Logic goes in `shared/` with a test first. `npm test && npm run typecheck`, then look at it in a browser.

## Status
- [x] Phase 1: done 30 Dec 2026, checked on live US and closed NSE data
- [x] Phase 2: done, paper-trade button and settling checked in the browser
- [x] Phase 3: done
- [x] Finish list F1-F5: done 30 Dec 2026. F2 used a stand-in answer, so a real AI call is still untested.
  F3 was tested from this PC against its own network address, not from a phone.
- [ ] Phase 4 (needs user): AI login or key; real phone; `start.bat`; Alpaca keys if wanted; first commit
- [ ] Phase 5: starts once the user has paper trades

## Next session
Ask which phase 4 items are done. Repository is initialised with no commits. The backtest
figures quoted in README are from before the quote-time fix, which does not change the backtest.

## Round 11 (1 Jan 2027)
- "How to use" is a full page (six daily steps with buttons) instead of a popup; sections rise in on scroll.
- `main.ts` split: `state.ts`, `chartview.ts`, `drawing.ts`.
- Styles regrouped on one spacing scale; chart toolbar wraps into two tidy rows.
- Alerts are also checked when the app opens. Browser test now covers backup restore and a fired alert.
- Past test can be reached on a phone from the Signal screen.

## Round 12 (1 Jan 2027): one engine, direction first
- [x] Direction from 4h and 1h, sideways filter, entry on 15m with the SMC rules, fee check, half at 0.5R and the rest at 1:3.
- [x] One rule choice drives the strip, Signal, SMC, stock list, Planner, Past test and AI prompts. The old weighted-score rule is gone.
- [x] Exit plan switch in Settings (close half early or hold for 1:3), both back-tested in Past test.
- [x] Measured on 52 symbols (60 days) and 4 coins (400 days), earlier part against later part.
- [x] Entries and exits shown: the chart draws the back-tested trades, Past test lists each one, and a pressed trade opens on the chart.
- [x] SMC zones, BOS, CHoCH and sweeps drawn on every intraday chart, with an SMC map for 4h, 1h and 15m.
- [x] Past test runs when opened and says why entries were skipped. The entry rules and results did not change.
- [x] Trend reversal rule, marked on the chart and back-tested, then checked on 38 symbols it had not seen: no edge (STRATEGY.md).
- [x] Every past trade explains its entry, stop and ending. Filters, sorting and bulk select in Past test; bulk select in the stock list.
- [x] Dark theme redone; high contrast, text size and blue/orange colours in Settings. Checked with axe-core from 320px to 1366px.
- [x] Ready for a free host (`render.yaml`), and published on GitHub. Not deployed yet: needs the user's own account.
- [ ] Asked for 70-80% winners: reached 63-66%. Next evidence must come from new data or 30+ paper trades, not more tuning.

## Round 13 (1 Jan 2027): right times, right prices, a chart that finds itself
- [x] Auto button; date ranges show which one is in use; choosing a timeframe puts the chart back in place.
- [x] One clock for the chart, lists and header, with a choice of your time or the exchange's.
- [x] Header and list show the same price and change. Index and coin percentages were wrong and are fixed.
- [x] Past trades: one label each with the result, and a note that they are history. Zones and reversals start switched off.
- [x] Renko ranges, one strip per indicator, live 1h to weekly candles, "Show only Buy / Sell", Undo after removing drawings, Play/Pause, full-screen messages.
- [x] More lists, sorting, filters with counts and AI questions.
- [x] Trading master plan written and approved.

## Round 14 (1 Jan 2027): the plan begins, and room to breathe
- [x] Risk limits for practice trades, late signals dropped, realistic costs, risk 0.5% a trade by default.
- [x] The long test: a recorder on the NIFTY 50 with four automatic gates. Started 1 Jan 2027, needs 125 trading days.
- [x] Review after each practice trade, what each mistake cost, and a weekly look back.
- [x] New look: one river-blue bar, flat pages without boxed cards, larger text, and a drawing of six timeframes flowing into one answer.
- [x] Past test and Practice are whole pages. Each page has an address, so Back works. Phone bar cut from seven to five.
- [x] Stock list and signal panel can be put away; drawing tools sit at the left of the chart; seldom-used buttons moved into More.
- [ ] Measure each source's real delay; results by rule in the journal; event warnings.

## Round 15 (1 Jan 2027): glass bar, motion, and everything in sight
- [x] See-through top bar and phone bar, solid for people who ask for less transparency or more contrast.
- [x] Pages slide in from their button's side, the marker glides, the price blinks when it moves. All off with reduced motion.
- [x] Boxed cards and the Buy / Sell / Wait badge are back, because the flat version made things hard to spot.
- [x] Past test sits beside the chart again, and is a full page too. A pressed trade keeps its list in sight.
- [x] Live light with the age of prices, a list of what just happened, own-list signals checked every minute, practice trades followed from any page.

## Round 16 (1 Jan 2027): research, a more careful AI, and speed
- [x] Research facts with sources in Learn, and given to the AI.
- [x] AI rules rewritten: facts first, both sides, then the risk manager. It follows the app's Wait, does not bend to a hopeful user, and says what must happen first and one lesson.
- [x] AI gets more exact numbers: every check, market state, costs, past trades and the last candles.
- [x] The app holds each AI plan against its own rules, the market state and the real price.
- [x] Planner warns when fees take more than 15% of the risk.
- [x] Faster: coin downloads together, quick time zones, instant switching from the list, quicker AI setting.
- [x] Tested and left out: first half hour predicts the last (Gao and others, 2018). 60 days, 22 symbols: won 37-54%, average from -0.10% to +0.04% a trade before fees, and no group was clearly good in both parts.

## Round 7 (1 Jan 2027): complete tools, clear times, phone layout, simpler code
- [x] Files moved into folders by job (chart, pages, panels, data, ui) with plain names
- [x] Times carry their day and year; market open or closed with a countdown; key figures
- [x] 24 indicators and more drawing tools (channel, shapes, Fibonacci extension, eraser)
- [x] Request timeouts, one retry, offline message, `/api/health`
- [x] Short hints in the app, new Learn articles, light-theme pictures in the README
- [x] Phone: rotation keeps the chart, higher chart, no sideways scroll (checked at 375 px in a browser, not on a real phone)
- [x] Put it on Render: it starts and asks for the access key (2 Jan 2027)
- [ ] Open it from a phone with the key
- [ ] Still not built: brush, chart patterns, compare symbols, news of its own, alerts while the app is closed

## Round 17 (2 Jan 2027): cleaner code, and the plan from here
- [x] `main.ts` split by job: `app/load-symbol.ts`, `app/redraw.ts`, `app/header.ts`, `ui/navigation.ts`, `ui/notice.ts`. No visible change.
- [ ] Start practising on market days (needs user): run the app so the long test records, and make paper trades
- [ ] Phone check on a real Android phone (needs user)
- [ ] Fyers prices on this PC: check how current they are
- [ ] New features, one at a time: company results day warnings, results by rule in the journal, chart patterns
