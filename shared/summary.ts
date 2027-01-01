// The numbers the AI is given. Everything it may quote has to be in here.
import type { Freshness } from './freshness.ts';
import { MARKETS, decimals, localClock, tzOffset } from './markets.ts';
import { feeWarning, scenarios, steps } from './planner.ts';
import { closedOnly } from './resample.ts';
import { ENTRY_TF, EXITS, measuredFor, type Analysis, type ExitId, type Rule } from './signal.ts';
import { RULES } from './smc.ts';
import { buildFrames } from './strategy.ts';
import type { Candle, SymbolData } from './types.ts';

interface About { rule: Rule; exit: ExitId; costPct: number; live: Freshness; now: number }

const WORD = { long: 'Buy', short: 'Sell' } as const;

export function summary(data: SymbolData, a: Analysis, { rule, exit, costPct, live, now }: About): string {
  const { market } = data;
  const n = (v: number) => v.toFixed(decimals(v));
  const clock = (t: number) => new Date((t + tzOffset(t, market)) * 1000).toISOString().slice(5, 16).replace('T', ' ');
  const bars = (tf: 15 | 60, count: number) => closedOnly(buildFrames(data, market)[tf], tf, market, now).slice(-count)
    .map((b: Candle) => `${clock(b.time)} ${n(b.open)} ${n(b.high)} ${n(b.low)} ${n(b.close)}`).join('\n');
  const left = MARKETS[market].close - localClock(now, market).minute;
  const won = a.trades.filter((t) => t.r > 0).length;
  const average = a.trades.reduce((sum, t) => sum + t.r, 0) / a.trades.length;
  const plan = a.plan;
  const ideas = scenarios(a, 100000, 1, 1, exit).map((s) => `${WORD[s.side]} beyond ${n(s.entry)}, stop ${n(s.stop)}, final target ${n(s.target2)}${s.withTrend ? '' : ' (not with the 4h and 1h trend)'}. ${feeWarning(s.entry, s.stop, costPct)}`).join('; ');
  return [
    `Symbol: ${data.symbol}, ${data.name} (${MARKETS[market].label}), prices from ${data.name.endsWith('(Binance)') ? 'Binance' : data.source}`,
    `Market now: ${live === 'live' ? `live${market === 'GL' ? '' : `, closes in ${left} minutes; every trade ends before the close`}` : live === 'closed' ? 'closed. Nothing can be entered now; plan for the next session' : 'prices are old, so nothing can be entered from them'}`,
    `Last price: ${n(a.price)}. Recent low ${n(a.support)}, recent high ${n(a.resistance)}`,
    `Timeframes (score from -100 down to +100 up, a trend needs 40): ${a.frames.map((f) => (f.reading ? `${f.label} score ${Math.round(f.reading.score)}, RSI ${Math.round(f.reading.rsi)}, average candle ${n(f.reading.atr)}` : `${f.label} no data`)).join('; ')}`,
    `Entry rule in use: ${rule === 'all' ? 'Smart Money rules, only in the direction of 4h and 1h' : rule === 'reversal' ? 'Trend reversal, which trades against the move before it and does not need 4h and 1h to agree' : `${RULES[rule].name}, only in the direction of 4h and 1h`}`,
    `The app's answer: ${a.side ? WORD[a.side] : 'Wait'}. ${a.reason}`,
    `Checks: ${steps(a).map((s) => `${s.label}: ${s.ok ? 'passed' : 'not passed'} (${s.detail})`).join('; ')}`,
    ...a.waiting.map((w) => `Waiting for: ${w.text}`),
    ...(plan ? [`The app's plan: ${WORD[plan.side]} at ${n(plan.entry)}, stop ${n(plan.stop)}, ${plan.half ? `close half at ${n(plan.target1)}, ` : ''}final target ${n(plan.target2)}`] : []),
    `Exit plan: ${EXITS[exit].steps.join(' ')} ${measuredFor(rule, exit)}.`,
    `Cost for buying and selling together: ${costPct}%`,
    `Past trades of this rule on this symbol: ${a.trades.length ? `${a.trades.length}, ${won} won, average ${average.toFixed(2)}R after costs${a.trades.length < 30 ? ' (fewer than 30, too few to judge)' : ''}` : 'none'}`,
    ...(ideas ? [`What-if levels, not tested: ${ideas}`] : []),
    `Closed 1h candles, exchange time (open high low close):\n${bars(60, 8)}`,
    `Closed ${ENTRY_TF}m candles, exchange time (open high low close):\n${bars(15, 16)}`,
  ].join('\n');
}
