# Architecture and system design

## Big picture

```mermaid
flowchart LR
  subgraph Device["Browser: desktop or phone"]
    UI[Web UI: charts, plan, backtest, coach]
    ENG[shared engine: indicators, strategy, backtest]
    LS[(localStorage)]
  end
  subgraph PC["Your PC"]
    SRV[Node server: static files + API]
    CACHE[(30 s memory cache)]
  end
  Y[Yahoo chart API]
  A[Alpaca data API]
  BR[Upstox or Fyers, your account]
  B[Binance public data]
  TV[TradingView widgets]
  C[AI: Gemini, Ollama, Anthropic API or claude command]
  UI --> ENG
  UI <--> LS
  UI -- /api/candles, /api/coach --> SRV
  SRV --> CACHE
  SRV --> Y
  SRV --> A
  SRV --> C
  SRV --> BR
  SRV --> B
  UI -- live coin ticks, WebSocket --> B
  UI -- framed widgets --> TV
```

**Why a server at all?** Browsers block direct calls to market data (CORS), and API keys must
never reach the browser. **Why is the engine in `shared/`?** One implementation runs in the UI and in tests, so what you see is what was tested.

## Folders

| Path | Responsibility |
|---|---|
| `shared/` | Pure logic, no browser or server APIs: types, `markets.ts`, `holidays.ts`, `time.ts` (every shown time, and whether a market is open), `stats.ts` (key figures and the day's move), resampling, indicators, `draw.ts` (drawing geometry), `bias.ts` (4h and 1h direction), `smc.ts` and `reversal.ts` (15m entries), `explain.ts`, `signal.ts` (the one engine every page uses), backtest, freshness, paper journal, `risk.ts`, `proof.ts` (long-test gates), AI contract (`coach.ts`, `knowledge.ts`, `summary.ts`, `prompt.ts`) |
| `server/` | `app.ts` (routing, security, gzip), `providers.ts` (data and cache), `brokers.ts`, `binance.ts`, `ai.ts`, `claude-cli.ts`, `recorder.ts` (long test, off on public hosts), `index.ts` (start-up, HTTPS) |
| `web/` | `src/main.ts` (start-up: connects the parts and keeps prices fresh), `styles.css`, `public/sw.js`, and the folders below |
| `web/src/app/` | `load-symbol.ts` (fetch, refresh, search), `redraw.ts` (draws what depends on the open symbol or a setting), `header.ts` (top bar, menus, access key) |
| `web/src/chart/` | `price-chart.ts` (series and indicators), `chart-area.ts` (layout, ranges, replay), `drawing-tools.ts` (clicks and hints), `drawing-layer.ts` (paints and hit-tests shapes), `trade-marks.ts` (SMC zones, trade boxes), `tradingview.ts` |
| `web/src/pages/` | `markets.ts`, `practice.ts`, `past-test.ts`, `long-test.ts` |
| `web/src/panels/` | `signal.ts`, `stock-list.ts`, `planner.ts`, `smc.ts`, `ai-help.ts`, `signal-strip.ts`, `timeframe-streams.ts`, `trade-list.ts`, `rule-options.ts` |
| `web/src/data/` | `api.ts` (every call to the server), `state.ts` (saved choices), `live-prices.ts`, `coin-stream.ts`, `alerts.ts` |
| `web/src/ui/` | `navigation.ts` (pages, tabs, addresses), `notice.ts`, `dom.ts`, `format.ts`, `clock.ts`, `market-status.ts`, `quote.ts`, `search.ts`, `display.ts`, `activity.ts`, `toast.ts`, `clipboard.ts` |
| `test/` | Node's built-in test runner |

## Data flow: loading a symbol

```mermaid
sequenceDiagram
  participant U as You
  participant W as Web UI
  participant S as Server
  participant P as Data provider
  U->>W: type RELIANCE
  W->>S: GET /api/candles?symbol=RELIANCE.NS
  S->>S: validate symbol, check cache
  S->>P: 5m (60 days) and 60m (1 year)
  P-->>S: raw bars
  S->>S: drop empty and out-of-session bars, align to grid
  S-->>W: { five, hour }
  W->>W: build 4h 1h 30m 15m 10m 5m
  W->>W: score closed candles, decide, plan
  W-->>U: chart, verdict, levels
  Note over W,S: repeats every 60 s while the tab is visible
```

## Data flow: AI review

```mermaid
sequenceDiagram
  participant W as Web UI
  participant S as Server
  participant C as Claude
  W->>W: shrink screenshot to 2000 px
  W->>S: POST /api/coach (image, note, computed numbers, language)
  S->>S: size, type and one-at-a-time checks
  S->>C: image + fixed instructions + JSON schema
  C-->>S: structured answer (verdict, levels, do, do not)
  S-->>W: JSON, rendered as plain text
```

The prompt borrows TradingAgents' roles (bull, bear, risk manager) but in **one call** instead of a
team of agents: much cheaper and fast enough for one person.

## API

| Method | Path | Returns |
|---|---|---|
| GET | `/api/health` | `{ ok, time }`; needs no key, for a host's health check |
| GET | `/api/config` | `{ provider, ai, aiReady, alpaca, brokers }` |
| GET | `/api/latest?symbol=&source=` | the newest price of one symbol |
| GET | `/api/quotes?symbols=` | last price and day change, up to 60 symbols |
| GET | `/api/candles?symbol=&source=yahoo\|alpaca\|upstox\|fyers\|demo` | `SymbolData` |
| GET | `/api/search?q=` | matching NSE, BSE, US, coin and futures symbols |
| POST | `/api/coach` | `CoachReport` |
| GET, POST | `/api/record` | the long test so far, or `null` on a public host; POST starts an update |

Errors are `{ "error": "readable message" }` with a matching status code.

## Networking

| Mode | Listens on | Who can reach it | Auth |
|---|---|---|---|
| `npm start` | `127.0.0.1:4173` | this PC only | none needed |
| `npm run lan` | `0.0.0.0:4173` | devices on your network | access key (header) |
| On a host (`render.yaml`, or `HOST` and `ALLOWED_HOST`) | `0.0.0.0:$PORT` | anyone can load the page; data needs the key | access key, required at start |

Outbound: `query1.finance.yahoo.com`, `data.alpaca.markets`, `data-api.binance.vision`, `api.upstox.com`, `api-t1.fyers.in`; from the browser `data-stream.binance.vision` and `tradingview-widget.com`; and whichever AI is set up: `generativelanguage.googleapis.com`, `api.anthropic.com`, or Ollama on `localhost:11434`.
**When the network is slow or gone:** the page gives up on a call after 90 seconds (10 minutes for the AI), tries a failed
read once more, and says when the device is offline; prices load again when it comes back. Server errors are shown as plain text.

Windows may ask to allow Node on private networks the first time you use `lan`; allow **private** only.
To use it away from home, a private mesh VPN is safer than opening a router port; set `ALLOWED_HOST` to its name, which also turns the access key on. HTTPS: see README.

## Data model

There is no database. The long test is one file, `records/long-test.json`, which Git ignores. The server keeps candles in memory for 30 seconds; the browser keeps
preferences in `localStorage`. Logical entities:

```mermaid
erDiagram
  WATCHLIST ||--o{ SYMBOL : lists
  SYMBOL ||--|| FEED : has
  FEED ||--o{ CANDLE : contains
  SYMBOL ||--o| ANALYSIS : "scored into"
  ANALYSIS ||--|{ TIMEFRAME_READING : "six of"
  ANALYSIS ||--o| PLAN : proposes
  SYMBOL ||--o| BACKTEST_REPORT : "replayed into"
  BACKTEST_REPORT ||--o{ TRADE : records
  COACH_REQUEST ||--|| COACH_REPORT : answers
  CANDLE { int time float open float high float low float close float volume }
  SYMBOL ||--o{ PAPER_TRADE : practised
  PAPER_TRADE { string side int openedAt float stopDist float rr int qty }
  PLAN { string side float entry float stop float target1 float target2 }
  TRADE { string side float entry float exit float pct string reason }
```

## System design notes

- **Scale:** one user. No queue, no database, no horizontal scaling.
- **Rate limits:** 30 s cache per symbol. Yahoo: two calls a symbol. Binance: about 15. Brokers: finished date ranges are cached an hour and calls are spaced out.
- **Transfer:** replies are gzipped; hashed assets are cached for a year.
- **Coins:** Binance first, Yahoo if that fails. The newest candle moves over a WebSocket; the verdict updates on the 60 s refresh.
- **Failure:** provider errors become a message on screen; the old symbol's levels are cleared when you switch.
- **Pages:** `setView()` in `web/src/ui/navigation.ts` is the only way a page, side tab or phone screen opens. It writes the address (`#/practice`), so Back and bookmarks work. What a view draws as it opens is in `web/src/app/redraw.ts`.
- **Activity:** `web/src/ui/activity.ts` holds the live light and the list of what happened. Anything worth telling calls `note()`; every toast does so by itself.
- **Glass bars:** the top bar and phone dock lie over the pages. `watchBars()` (in `navigation.ts`) measures them into `--bar` and `--foot`, which pad everything that scrolls beneath.
- **Speed:** coin pages are fetched together and finished pages kept in memory; the page reuses candles it fetched in the last minute when a stock is opened, then refreshes; the stock list loads a few at a time.
- **Times:** UTC internally; `web/src/ui/clock.ts` shifts what is shown to this device's time (default) or the exchange's. Sessions, signals and day/week candles always use the exchange's. `shared/time.ts` writes each time with its day (Today, Yesterday or the date, with the year once it is not this year's).
- **Header and list prices:** the provider's own last or closing price against the previous daily close (coins: Binance's 24-hour change), never a guess from candles.
- **NSE closing auction:** candles from 15:15 that never moved (Aug to Dec 2026) are dropped when loaded, because nobody could trade them.
- **Known limits:** Yahoo can be delayed about 15 minutes, so the newest "closed" candle may be incomplete;
  Alpaca's free feed is IEX only, so volume is partial; `shared/holidays.ts` needs each new year's list added, and half-days are not modelled.

## Tools

| Tool | Used for |
|---|---|
| Node.js, TypeScript | server, shared logic, tests |
| Vite | building the web app |
| lightweight-charts | candlestick rendering |
| lucide | icons |
| @anthropic-ai/sdk | AI coach |
| Fontsource (IBM Plex Sans) | fonts bundled locally, so no font CDN |
