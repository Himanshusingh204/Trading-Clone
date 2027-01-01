import { MIN_MOVEMENT, TREND_SCORE } from './bias.ts';
import { LOOKBACK, STRETCHED } from './reversal.ts';
import { EXITS, FINAL_R, MAX_COST_SHARE, makePlan, type Analysis, type ExitId } from './signal.ts';
import { sizePosition, type Plan } from './strategy.ts';
import type { Side } from './types.ts';

export interface PlanInput { entry: number; stop: number; target: number; capital: number; riskPct: number; step?: number; costPct?: number }

/** The signal refuses trades whose fees are too large for their stop; other plans get the same check. */
export function feeWarning(entry: number, stop: number, costPct: number): string {
  const share = ((costPct / 100) * entry) / Math.abs(entry - stop);
  return share > MAX_COST_SHARE ? `Fees would take about ${Math.round(share * 100)}% of what you risk. The stop is too close: better to skip.` : '';
}

/** Checks a plan the user wrote themselves, before any money or practice trade goes on it. */
export function reviewPlan({ entry, stop, target, capital, riskPct, step, costPct = 0 }: PlanInput) {
  const side: Side | null = stop < entry && target > entry ? 'long' : stop > entry && target < entry ? 'short' : null;
  if (!side || !(entry > 0)) {
    return { side: null, reward: 0, breakEven: 0, qty: 0, cost: 0, loss: 0, profit: 0, warnings: ['Stop and target must be on opposite sides of the entry.'] };
  }
  const { qty, cost, risk } = sizePosition(capital, riskPct, entry, stop, step);
  const reward = Math.abs(target - entry) / Math.abs(entry - stop);
  const warnings: string[] = [];
  // Prices are typed to two decimals, so allow for that rounding.
  if (reward < FINAL_R - 0.02) warnings.push(`The target is less than ${FINAL_R} times the risk (1:${FINAL_R}). Move the target further or skip this trade.`);
  if (riskPct > 2) warnings.push('Risking more than 2% on one trade can empty an account quickly.');
  const fees = feeWarning(entry, stop, costPct);
  if (fees) warnings.push(fees);
  if (!qty) warnings.push('This capital and risk are too small for one share.');
  // Share of such trades that must win just to end level, before costs.
  const breakEven = 100 / (1 + reward);
  return { side, reward, breakEven, qty, cost, loss: risk, profit: qty * Math.abs(target - entry), warnings };
}

export interface PriceAlert { price: number; above: boolean }

export const alertHit = (alert: PriceAlert, last: number) => (alert.above ? last >= alert.price : last <= alert.price);

/** Retracement levels of the move from `from` to `to`. */
export const fibLevels = (from: number, to: number) =>
  [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].map((ratio) => ({ ratio, price: to - (to - from) * ratio }));

export interface Step { label: string; ok: boolean; detail: string }

/** The same checks the engine makes, in order, in plain words. */
export function steps({ bias, side, waiting, reason, reversal }: Analysis): Step[] {
  const fees: Step = { label: 'Stop wide enough for fees', ok: !!side, detail: side ? 'yes' : reason.startsWith('An entry came') ? 'no, skip this one' : 'checked when an entry comes' };
  if (reversal) {
    const f = reversal.forming;
    const low = f?.side === 'long';
    return [
      { label: 'New extreme, then back', ok: !!side || !!f, detail: side ? 'yes' : f ? `price poked ${low ? 'below a low' : 'above a high'} and came back` : `needs a poke beyond a swing point at the lowest or highest price of ${LOOKBACK} candles` },
      { label: 'Move is stretched', ok: !!side || !!f?.stretched, detail: side ? 'yes' : f ? `RSI ${Math.round(f.rsi)}, needs ${low ? `${STRETCHED} or less` : `${100 - STRETCHED} or more`}` : 'not checked until the step above passes' },
      { label: '15m breaks the other way', ok: !!side, detail: side ? `${side === 'long' ? 'Buy' : 'Sell'} entry on the last closed candle` : waiting.length ? 'waiting for the close' : 'not yet' },
      fees,
    ];
  }
  const way = (view: typeof bias.h4) => (!view ? 'not enough history' : view.side ? `${view.side === 'long' ? 'up' : 'down'} (score ${Math.round(view.score)})` : `not clear yet (score ${Math.round(view.score)}; it needs ${TREND_SCORE} and a break of structure the same way)`);
  const moving = bias.movement >= MIN_MOVEMENT;
  const wanted = bias.side === 'long' ? 'Buy' : 'Sell';
  return [
    { label: '4h direction', ok: !!bias.h4?.side, detail: way(bias.h4) },
    { label: '1h agrees', ok: !!bias.h1?.side && bias.h1.side === bias.h4?.side, detail: way(bias.h1) },
    { label: 'Not sideways', ok: moving, detail: Number.isNaN(bias.movement) ? 'not enough history' : `${Math.round(bias.movement * 100)}% one-way movement, needs ${MIN_MOVEMENT * 100}%` },
    { label: '15m entry', ok: !!side, detail: side ? `${wanted} entry on the last closed candle` : !bias.side ? 'not checked until the steps above pass' : waiting.length ? `waiting for a ${wanted} entry` : `no ${wanted} level nearby yet` },
    fees,
  ];
}

/** Whether half the quantity can be sold: one share cannot be split. */
export const halfOf = (qty: number, step = 1): number => Math.floor(qty / 2 / step + 1e-9) / Math.round(1 / step);

const firstNumber = (text: string) => Number(/\d+(\.\d+)?/.exec(text.replace(/,/g, ''))?.[0] ?? NaN);

/** What the app itself says at the moment the AI is asked. */
export interface Known { last: number; side: Side | null; live: boolean }

/** An AI can invent prices or be talked into a trade. Its plan is held against the real price and the app's own rules. */
export function checkAiPlan(plan: { verdict: string; entry: string; stop: string; targets: string[] }, { last, side, live }: Known): string[] {
  if (plan.verdict === 'wait') return [];
  if (!live) return ['The market is not live now, so this cannot be entered. Treat it as something to watch next session.'];
  const ahead = side === plan.verdict ? [] : [side ? 'The AI says the opposite of the app\'s rules. Do not trade when they disagree.' : 'The app\'s rules say Wait, so the AI is going further than anything that was tested. Waiting is safer.'];
  return [...ahead, ...checkPrices(plan, last)];
}

function checkPrices(plan: { verdict: string; entry: string; stop: string; targets: string[] }, last: number): string[] {
  const entry = firstNumber(plan.entry);
  const stop = firstNumber(plan.stop);
  const targets = plan.targets.map(firstNumber).filter((v) => v > 0);
  const target = targets[0] ?? NaN;
  const final = targets.at(-1) ?? NaN;
  if (![entry, stop, target].every((v) => v > 0)) return ['The AI gave no complete entry, stop and target. Do not trade from this answer.'];
  const dir = plan.verdict === 'long' ? 1 : -1;
  const warnings: string[] = [];
  if (!((entry - stop) * dir > 0 && (target - entry) * dir > 0)) warnings.push('The AI put the stop or target on the wrong side of the entry. Ignore this plan.');
  if (!(Math.abs(entry / last - 1) <= 0.03)) warnings.push('The AI entry is more than 3% away from the real price. It may have misread the chart.');
  else if (Math.abs(final - entry) < (FINAL_R - 0.02) * Math.abs(entry - stop)) warnings.push(`The AI's last target is less than ${FINAL_R} times the risk (1:${FINAL_R}).`);
  return warnings;
}

const STOP_ATR = 1.5;

export interface Scenario extends Plan {
  qty: number;
  loss: number;
  profit: number;
  /** Whether 4h and 1h support this direction right now. */
  withTrend: boolean;
}

/**
 * "If price gets there" plans from the real support, resistance and 15m ATR, with the same exits as
 * the Signal. The break itself is not backtested.
 */
export function scenarios({ support, resistance, frames, bias }: Analysis, capital: number, riskPct: number, step = 1, exit: ExitId = 'half'): Scenario[] {
  const atr = frames.find((f) => f.tf === 15)?.reading?.atr ?? NaN;
  if (!(atr > 0) || !(resistance > support)) return [];
  return ([['long', resistance], ['short', support]] as const).map(([side, entry]) => {
    const dir = side === 'long' ? 1 : -1;
    const risk = atr * STOP_ATR;
    const size = sizePosition(capital, Math.min(2, riskPct), entry, entry - dir * risk, step);
    return {
      ...makePlan(side, entry, entry - dir * risk, exit),
      qty: size.qty, loss: size.risk, profit: size.risk * EXITS[exit].fullR, withTrend: bias.side === side,
    };
  });
}
