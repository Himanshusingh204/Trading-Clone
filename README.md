# <img src="web/public/icon.svg" width="30" align="top" alt=""> Sangam

**Six timeframes, one decision.** A chart-study app for Indian and US stocks, coins and gold: 4h to 5m side by side,
direction from 4h and 1h with entries on 15m, a back-test that explains every trade, paper trading, and an AI coach.
Works on computers, tablets and phones.

> A study tool for your own use. It places no orders and is not investment advice. Its rules have **no proven edge**.

## Quick start

1. Install [Node.js](https://nodejs.org) 22.18 or newer. No database and no account are needed.
2. Get the code: on this page press **Code > Download ZIP** and unpack it, or run `git clone https://github.com/Himanshusingh204/Trading-Clone`.
3. **Windows:** double-click `start.bat`. The app opens in your browser.
   **Mac or Linux:** in the folder, run:

```bash
npm install
npm start          # builds, then serves http://localhost:4173
```

## Share it with a friend

| Way | How | Good to know |
|---|---|---|
| **Their own copy** (best) | Send them this page; they follow the Quick start | Nothing is shared, and it works while your PC is off |
| **Your hosted copy** | Host it (next section), then send the address and the key privately | They share your limits. Each person's list and journal stay in their own browser |
| **Same Wi-Fi** | Run `npm run lan` and send the "Phone" link | Only while your PC is on |

## Host it free

GitHub Pages and other file-only hosts do not work, because the app needs its small Node server to fetch prices.
[Render](https://render.com) has a free plan that runs it, and `render.yaml` holds the settings.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Himanshusingh204/Trading-Clone)

1. Press the button, sign up or sign in, and press **Apply**. The first build takes a few minutes.
2. In the service, open **Environment** and copy the value of `ACCESS_KEY`.
3. Open the `https://….onrender.com` address and enter that key once on each device.

What to expect from the free plan:
- It sleeps after 15 minutes without visitors; the next visit takes about a minute.
- It includes 750 hours a month for all your free services together, which is enough for one app.
- **Yahoo may refuse requests from hosting companies.** If stocks show a "rate limiting" message there, coins still work
  (Binance), and US stocks work with free Alpaca keys added under **Environment**. For Indian stocks, run it on your own PC.
- `docs/SECURITY.md` says what is safe to put on a host. Keep the key private.

Free and only for your own devices: run it on your PC and reach it with Tailscale (see HTTPS below).

## More ways to open it

| You want | Do this |
|---|---|
| Desktop app window | Open the link in Chrome or Edge, then use the address bar's **Install** button |
| Phone | Run `npm run lan`, open the "Phone" link it prints (PC on, same Wi-Fi), then "Add to Home screen". If it prints two links, try each. Set `ACCESS_KEY` in `.env` so the link survives a restart; allow Node on private networks if Windows asks |
| Official US data | Put free Alpaca keys in `.env`, pick **Alpaca** |

## HTTPS (optional)

Plain `http://localhost` is fine on the PC itself. For a phone, HTTPS protects the link and lets the browser install it as an app.

- **Easiest, free: [Tailscale](https://tailscale.com)** on the PC and the phone. Set `ALLOWED_HOST=<pc-name>.<tailnet>.ts.net` and a long `ACCESS_KEY` in `.env`, run `npm start`, then `tailscale serve --bg 4173`. Open the "HTTPS name" link it prints. Only your own devices can reach it.
- **Your own certificate:** set `TLS_CERT` and `TLS_KEY` (for example made with [mkcert](https://github.com/FiloSottile/mkcert), whose root certificate the phone must also trust), then `npm run lan`.

## Cost: everything has a free option

| Part | Free choice | Catch |
|---|---|---|
| India and US prices, name search | Yahoo (default, no key) | Unofficial and delayed; its terms bar automated access |
| NSE prices from your broker | Upstox or Fyers token in `.env`, then pick it in Settings | Your account only; Fyers token expires daily |
| Official US prices | Alpaca free keys | IEX feed only; no India |
| AI coach | `GEMINI_API_KEY` from [Google AI Studio](https://aistudio.google.com/apikey) | Daily limits; free-tier data may be used by Google |
| AI coach, fully private | `OLLAMA_MODEL` (a vision model on your PC) | Needs a capable PC; slower and weaker |
| AI coach, if you have Claude Code | Used automatically when no key is set (`claude` command, your login) | Counts against your plan limits |
| AI coach, manual | **Copy AI prompt** into any AI chat | Manual |

Copy `.env.example` to `.env`, fill one AI line and restart. Anthropic (`ANTHROPIC_API_KEY`, paid) still works.

## Works with other tools

- **TradingView:** the Signal tab links to the same symbol's chart there.
- **Spreadsheets and trade journals:** export from the Practice tab, or **Save as CSV** in Past test, reasons included.
- **Brokers:** price data only. No order can be placed from this app.

## Using it

New to trading? Press **?** for a short guide.

| Where | What you get |
|---|---|
| Stocks (left) | Your list with Buy, Sell or Wait; NIFTY 50, banks, indices, US stocks and ETFs; suggestions while typing; **Select several** to add or remove many |
| Markets page | Indices, gainers, losers, crypto, metals, currencies; heatmap, screener, economic calendar, news and company results (TradingView widgets) |
| Markets | NSE, US, and "Crypto+Gold" (coins, gold, silver, oil) |
| Chart | W, D, 4h to 5m; 1D to All ranges; eight chart styles; all six side by side. **Auto** brings a dragged or zoomed chart back to the right place. **Clock**: your time or the exchange's |
| Chart tools | Trend line, ray, horizontal and vertical line, box, text, Fibonacci, long/short position, measure, price alert, magnet, hide, undo/redo, save picture, send to AI |
| Replay | Past candles one at a time, future hidden |
| Indicators | EMA 20/50/200, Bollinger, VWAP, Supertrend, volume, RSI, MACD, Stochastic, ADX, Donchian, each in its own strip |
| Signal | Buy, Sell or Wait with five checks, entry, stop and targets; hidden when the market is closed |
| Exit plan | In Settings: close half early, or hold everything for 1:3. Every page follows it; Past test shows both |
| SMC | Pick the entry rule used on every page (order block, fair value gap, liquidity sweep, all three, or trend reversal), see the SMC map of 4h, 1h and 15m, and back-test each rule |
| On the chart | SMC zones, BOS, CHoCH, sweeps and reversals; past trades from entry arrow (green won, red lost) to exit square. Pick what you see with **Show** under the chart |
| Planner | Your own entry, stop and target: quantity, possible loss and gain, break-even win rate, a four-point check before practising; price alerts |
| AI plan | "Ask AI to make a plan" on the Signal tab; impossible or far-off AI prices are flagged |
| AI help | Ready prompts for ChatGPT, or review a chart picture |
| Past test | Every past trade on this stock with entry, stop, target and exit, after costs; each says **why** it was taken and how it ended. Filter, sort, tick several, step through them on the chart or save them. Also why other entries were skipped |
| Settings | Price source, exit plan, theme (light, dark, high contrast), text size, blue and orange in place of green and red |
| Practice | Paper trades, results, CSV export, backup and restore file |

Price alerts only fire while the app is open. D and W charts are for viewing; the Signal does not use them.

## Be honest with yourself about the signals

Measured on 1 Jan 2027 with the app's own back-test. Costs: 0.1% (India), 0.05% (US, metals, coins).

| Data | Version | Trades | Winners | Average per trade |
|---|---|---|---|---|
| 60 days, 52 symbols | Old Signal rule | 7,572 | 43% | -0.07R |
| | Old SMC rules | 10,126 | 25-28% | -0.12R to -0.20R |
| | **Now, close half early** | 809 | **63%** | -0.05R |
| | **Now, hold for 1:3** | 722 | **42%** | +0.08R |
| 400 days, 4 coins | Old Signal rule | 10,892 | 41% | -0.08R |
| | Old SMC rules | 15,092 | 20-22% | -0.14R to -0.19R |
| | **Now, close half early** | 1,239 | **66%** | -0.02R |
| | **Now, hold for 1:3** | 1,064 | **34%** | +0.06R |
| 60 days, 33 **new** symbols | Now, close half early | 385 | 62% | -0.05R |
| | Now, hold for 1:3 | 359 | 42% | -0.01R |
| 400 days, 5 **new** coins | Now, close half early | 1,820 | 62% | -0.10R |
| | Now, hold for 1:3 | 1,555 | 30% | -0.02R |

The separate **Trend reversal** rule did worse: on 33 stocks it had never seen, 52% winners and -0.11R per trade after costs.
On 5 new coins it came out level (+0.03R). Use it to study turns, not to trade them.

- More winners and far fewer trades, but still **no proven edge**: after costs the result is about zero.
- Part of the higher win rate comes from closing half early, which makes many wins small. Holding for 1:3 wins less often but averaged slightly more; its small profit was gone on symbols not used to choose the rules. Judge by "Average per trade".
- 70-80% winners with a full 1:3 target did not appear in any version tested. Do not believe a tool that promises it.

Treat it as a way to learn discipline, and paper-trade first.

## Commands

```bash
npm test           # engine and server tests
npm run typecheck
npm run e2e        # browser smoke test; needs internet and Edge or Chrome
```

## Documentation

| File | Contents |
|---|---|
| [docs/MASTER_PLAN.md](docs/MASTER_PLAN.md) | Roadmap and current status |
| [docs/PLAN.md](docs/PLAN.md) | Intent, approaches considered, decisions |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architecture, system design, data flow, networking, data model, tools |
| [docs/STRATEGY.md](docs/STRATEGY.md) | Exact signal, entry, exit and backtest logic |
| [docs/SECURITY.md](docs/SECURITY.md) | Threats and protections |
| [docs/COMPLIANCE.md](docs/COMPLIANCE.md) | India and US rules, data terms, licences |
| [docs/WIREFRAMES.md](docs/WIREFRAMES.md) | Screen layouts and design system |

## Licence and privacy

No licence file is included, so all rights stay with the author; ask before reusing the code in another project.
Your keys live in `.env`, which Git ignores. Never commit it.

## Fyers token

Put `FYERS_APP_ID` and `FYERS_SECRET` in `.env`, run `npm run fyers-login`, and restart the app. The token stops working at 6:30 AM each day.

Run `npm run check-tokens` to see which keys are set and whether the Upstox or Fyers token still works.

## How a signal is made

4h and 1h give the direction, a sideways market is skipped, and one of three Smart Money rules gives the entry on 15m.
The trend reversal rule is separate and trades against the earlier move.
One engine (`shared/signal.ts`) feeds the strip, Signal, SMC, the stock list, Planner and Past test. Details: [docs/STRATEGY.md](docs/STRATEGY.md).
