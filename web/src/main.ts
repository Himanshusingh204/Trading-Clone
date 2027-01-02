// Starting point: loads the styles and icons, connects the parts and keeps prices fresh.
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/anek-latin/400.css';
import '@fontsource/anek-latin/500.css';
import '@fontsource/anek-latin/600.css';
import './styles.css';
import { AlignJustify, ArrowRight, ArrowUpRight, CircleDashed, Equal, Eraser, ListPlus, MoveDiagonal, MoveUpRight, Bell, BookOpen, Camera, ChartCandlestick, Crosshair, Ellipsis, Eye, Globe, History, Layers, LayoutGrid, List, Magnet, Maximize, Minus, NotebookPen, PanelLeft, PanelRight, PencilRuler, Play, Redo2, RefreshCw, Rewind, Ruler, Search, SeparatorVertical, RotateCcw, Settings, SkipForward, SlidersHorizontal, Sparkles, SquareDashed, Target, Trash2, TrendingUp, Type, Undo2, X, createIcons } from 'lucide';
import { bindCallBar } from './panels/signal-strip.ts';
import { getConfig } from './data/api.ts';
import { INDICATORS } from './chart/price-chart.ts';
import { bindChartControls, drawCharts } from './chart/chart-area.ts';
import { startMarketStatus } from './ui/market-status.ts';
import { setupCoach } from './panels/ai-help.ts';
import { bindClock } from './ui/clock.ts';
import { bindDisplay } from './ui/display.ts';
import { bindActivity, showMood } from './ui/activity.ts';
import { $, h } from './ui/dom.ts';
import { bindDrawingTools } from './chart/drawing-tools.ts';
import { startLive } from './data/live-prices.ts';
import { watchTrades } from './pages/practice.ts';
import { refreshWatchCalls } from './panels/stock-list.ts';
import { current, state } from './data/state.ts';
import { notice } from './ui/notice.ts';
import { watchBars, setView, followAddress, bindPanes, bindPages } from './ui/navigation.ts';
import { alerts, parts, bindTrades, drawPlanner, ruleChanged, redrawColours, redrawTimes, chartSummary } from './app/redraw.ts';
import { load, moodNow } from './app/load-symbol.ts';
import { bindHeader, bindIndicators, offerSources, askForKey, welcome } from './app/header.ts';

function start() {
  createIcons({ icons: { AlignJustify, ArrowRight, ArrowUpRight, CircleDashed, Equal, Eraser, ListPlus, MoveDiagonal, MoveUpRight, Bell, BookOpen, Camera, ChartCandlestick, Crosshair, Ellipsis, Eye, Globe, History, Layers, LayoutGrid, List, Magnet, Maximize, Minus, NotebookPen, PanelLeft, PanelRight, PencilRuler, Play, Redo2, RefreshCw, Rewind, Ruler, Search, SeparatorVertical, RotateCcw, Settings, SkipForward, SlidersHorizontal, Sparkles, SquareDashed, Target, Trash2, TrendingUp, Type, Undo2, X } });

  parts.open = (symbol) => void load(symbol);
  bindDisplay(redrawColours);
  bindActivity();
  bindHeader();
  bindPages();
  bindPanes();
  watchBars();
  bindTrades();
  bindIndicators();
  $('indicator-list').append(...INDICATORS.flatMap(([, , name, help]) => [h('dt', {}, name), h('dd', {}, help)]));
  parts.syncCallBar = bindCallBar(ruleChanged);
  bindChartControls();
  parts.syncClock = bindClock(redrawTimes);
  bindDrawingTools({
    addAlert: (level, last) => alerts.add(state.symbol, level, last),
    openPlanner: (plan) => { current.preview = plan; drawPlanner(plan); setView('planner'); drawCharts(); },
    askAi: (picture) => { parts.coach.attach(picture); setView('coach'); },
  });
  parts.coach = setupCoach(chartSummary, () => current.data && current.analysis && { last: current.data.five.at(-1)?.close ?? NaN, side: current.analysis.side, live: current.live === 'live' });

  startMarketStatus();
  followAddress('replace');
  drawCharts();
  welcome();

  getConfig().then((config) => {
    offerSources(config);
    parts.coach.showAi(config.ai, config.aiReady);
    void load();
    // Catch alerts that were crossed while the app was closed.
    void alerts.check();
    // Record finished paper trades before their price history ages out.
    void watchTrades();
  }).catch((e: Error & { status?: number }) => (e.status === 401 ? askForKey(e.message) : notice(e.message)));

  startLive(() => void load(state.symbol, true), () => showMood(moodNow(), true));
  // A phone that loses signal must say so, and catch up the moment it returns.
  addEventListener('offline', () => { showMood('old'); notice('No internet. The prices on screen are not updating.'); });
  addEventListener('online', () => { notice(''); void load(state.symbol, Boolean(current.data)); });
  // Coming back to the tab should not show old prices while waiting for the next refresh.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && current.data) void load(state.symbol, true); });
  // A full refresh once a minute keeps indicators and signals right.
  setInterval(() => {
    if (!document.hidden) {
      void load(state.symbol, true);
      refreshWatchCalls();
    }
    void watchTrades();
    // Alerts are checked even when the tab is in the background.
    void alerts.check();
  }, 60_000);
}

start();
