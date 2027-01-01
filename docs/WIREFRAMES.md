# Screens and design

## Desktop
```
┌ logo ─ search ─ India|US ─────────────────────────────────────── help ─ settings ┐
├──────────────┬───────────────────────────────────────────────┬───────────────────┤
│ Stocks       │ name  price  change                  verdict  │ Signal | Planner  │
│ NIFTY   Sell │ W D 4h 1h 30m 15m 10m 5m   Replay All-six Ind │ AI | Test | Prac. │
│ BANK    Wait │ ┌tools┐┌──────────── one chart ─────────────┐ │ ┌ verdict card ─┐ │
│ ...          │ │     ││ O H L C                            │ │ entry/stop/target │
│ + Add        │ └─────┘└────────────────────────────────────┘ │ practice button   │
│              │ 1D 5D 1M 3M 6M 1Y All            replay keys  │ details (closed)  │
└──────────────┴───────────────────────────────────────────────┴───────────────────┘
```

## Phone (under 900 px)
```
┌ logo  search  India|US  ? ⚙ ┐
│ one section at a time       │
├─────────────────────────────┤
│ Stocks Chart Signal Planner │
│ AI  Practice                │
└─────────────────────────────┘
```

## User flow
```mermaid
flowchart TD
  A[Open app] --> B[Pick market and symbol]
  B --> C{Signal verdict}
  C -- Wait --> D[Check watchlist or come back later]
  C -- Setup --> E[Read signal and why]
  E --> F[Run backtest]
  F --> G[Optional: AI review of screenshot]
  G --> H[You decide and trade elsewhere, or not]
```

## Design system
| Token | Light | Dark |
|---|---|---|
| Surface | `#ffffff` | `#171e33` |
| Ink | `#141b30` | `#e8eaf4` |
| Brand (marigold) | `#f0a81c` | `#f0a81c` |
| Up | `#077a62` | `#35c7a4` |
| Down | `#c4323f` | `#ff7a80` |

- Type: IBM Plex Sans everywhere, tabular numbers. Icons: Lucide.
- Logo: six streams meeting in one candle, the six timeframes.
- Direction is never colour alone: always with a word, sign or icon.
- Keyboard focus is visible; reduced-motion is respected.
