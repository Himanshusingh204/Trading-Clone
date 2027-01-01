# Sangam: plan

Sangam means confluence: six timeframes flowing into one decision.

## Intent
A private, personal chart-reading assistant for Indian (NSE) and US stocks that shows 4h, 1h, 30m,
15m, 10m and 5m together, suggests entry/exit levels with reasons, backtests that exact rule, and
reads a chart screenshot with AI to say what to do and what not to do.

## Non-goals
Placing orders, broker login, selling or sharing signals, tick data, options chains, drawing tools.

## Approaches considered
| Approach | Good | Bad | Verdict |
|---|---|---|---|
| Static site only | simplest to host | browsers block market data (CORS); AI key would sit in the browser | rejected |
| Python (FastAPI) + React | close to the reference repos | two languages; Python is not installed on this PC | rejected |
| **TypeScript: small Node server + web app** | one language, runs with `npm start`, same UI on desktop and phone | phone needs the PC switched on | **chosen** |
| Electron / Capacitor native apps | real app icons | heavy toolchains, little gain for one user | later, if wanted |

## Decisions
- Vite + plain TypeScript, no UI framework. Server has no framework; Node runs its `.ts` directly.
- Charts: TradingView's open-source `lightweight-charts` (Apache-2.0, attribution kept). Name, logo and design are our own.
- Data: Yahoo (default, personal use, delayed), Alpaca (official, US, free key), Demo (offline).
- Candles: fetch 5m and 60m only; build 10m/15m/30m from 5m and 4h from 60m, anchored to the exchange open.
- Signals use **closed candles only**. The live signal and the backtest call the same function.
- AI: Claude vision, key stays on the server. Without a key, a "Copy prompt" button still works.
- Bind to 127.0.0.1. Phone access is an explicit `npm run lan` with an access key.

## Inspiration (ideas only, no code copied)
- TradingAgents (Apache-2.0): bull case, bear case, risk manager review.
- Vibe-Trading (MIT): natural-language analysis, data-source fallback, India + US.
- backtrader (GPL-3.0): bar-by-bar backtest with costs. Its code is deliberately not used, so GPL does not apply.

## Look
Ink navy and white themes, marigold brand colour, teal/red only for up/down (always with a word or
arrow too). Bricolage Grotesque for headings, IBM Plex Sans for UI, tabular numbers. The one signature
element is the **confluence rail**: six timeframe cells leading into the verdict.

## Build order
1. Engine (indicators, resample, strategy, backtest) with tests
2. Server (data providers, security, AI)
3. UI
4. Verify in a real browser, desktop and phone sizes
5. Documentation
