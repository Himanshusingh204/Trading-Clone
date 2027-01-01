// What the app remembers: choices saved in this browser, and what is on screen right now.
import { DEFAULT_SYMBOLS, marketOf, tfLabel, type Timeframe } from '../../shared/markets.ts';
import { DAY, WEEK } from '../../shared/chartdata.ts';
import type { Trade } from '../../shared/backtest.ts';
import type { Drawing } from '../../shared/draw.ts';
import type { Freshness } from '../../shared/freshness.ts';
import { EXITS, type Analysis, type ExitId, type Rule } from '../../shared/signal.ts';
import { RULES } from '../../shared/smc.ts';
import type { Plan } from '../../shared/strategy.ts';
import type { MarketId, SymbolData } from '../../shared/types.ts';
import type { ChartStyle, Toggle } from './chart.ts';

export function stored<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
}
export const save = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

/** What the app draws on the chart by itself. */
export type Layer = 'smc' | 'trades' | 'turns';

/** The user's choices. Saved, so the app opens the way it was left. */
export const state = {
  symbol: stored('symbol', '^NSEI'),
  source: stored('source', ''),
  layout: stored<'grid' | 'single'>('view', 'single'),
  tf: stored<number>('tf', 15 satisfies Timeframe),
  toggles: new Set(stored<Toggle[]>('toggles', ['ema20', 'ema50', 'volume'])),
  layers: new Set(stored<Layer[]>('marks', ['trades'])),
  watch: { ...DEFAULT_SYMBOLS, ...stored<Partial<Record<MarketId, string[]>>>('watch', {}) } as Record<MarketId, string[]>,
  style: stored<ChartStyle>('style', 'candles'),
  drawings: stored<Record<string, Drawing[]>>('drawings', {}),
};

/** What is on screen now. Gone when the page closes. */
export const current = {
  data: null as SymbolData | null,
  analysis: null as Analysis | null,
  live: 'stale' as Freshness,
  /** Lines from the Planner, shown instead of the rule's own. */
  preview: null as Plan | null,
  /** One past trade picked from a list, drawn with its stop and target. */
  trade: null as Trade | null,
  /** A second symbol drawn over the chart. */
  compared: null as SymbolData | null,
  /** How many candles are revealed while replaying; null when live. */
  replay: null as number | null,
  drawingsHidden: false,
};

/** The entry rule used by every page. */
export const chosenRule = (): Rule => {
  const rule = stored<Rule>('rule', 'all');
  return rule !== 'all' && !(rule in RULES) ? 'all' : rule;
};
/** How trades are closed, picked in Settings. */
export const chosenExit = (): ExitId => {
  const exit = stored<ExitId>('exit', 'half');
  return exit in EXITS ? exit : 'half';
};
/** Round-trip cost in percent: fees, taxes and slippage. */
export const costFor = (id: MarketId) => Number(localStorage.getItem(`cost:${id}`) ?? (id === 'IN' ? 0.1 : 0.05));
export const capitalFor = (id: MarketId) => Number(localStorage.getItem(`capital:${id}`) ?? (id === 'IN' ? 100000 : 2000));
/** Never above 2% on one trade, whatever was typed. */
export const riskPct = () => Math.min(2, Number(localStorage.getItem('risk') ?? 1));

export const market = () => marketOf(state.symbol);
export const intervalLabel = (tf: number) => (tf === DAY ? 'D' : tf === WEEK ? 'W' : tfLabel(tf));

/** Marks the chosen button in a group of buttons. */
export const press = (group: HTMLElement, attr: string, value: string) => {
  for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset[attr] === value));
};
