// Keeps the long test going: looks at the fixed list after the close and writes down every new finished trade.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { asOfTime } from '../shared/freshness.ts';
import { MARKETS, localClock } from '../shared/markets.ts';
import { FROZEN, type Ledger, type Recorded } from '../shared/proof.ts';
import { closedOnly } from '../shared/resample.ts';
import { backtest } from '../shared/signal.ts';
import type { SymbolData } from '../shared/types.ts';
import { UserError } from './errors.ts';

const EVERY = 20 * 3600;

const fresh = (now: number): Ledger => ({ version: FROZEN.version, start: now, updated: 0, days: [], failed: [], half: [], full: [] });

/** Adds the trades one symbol finished since the last look. Trades already written down are never changed. */
export function add(ledger: Ledger, data: SymbolData, now: number): void {
  const five = closedOnly(data.five, 5, 'IN', asOfTime(now, data.quoteTime));
  for (const exit of ['half', 'full'] as const) {
    const since = Math.max(ledger.start, ...ledger[exit].filter((t) => t.symbol === data.symbol).map((t) => t.exitTime));
    const { trades } = backtest({ five, hour: data.hour }, 'IN', FROZEN.costPct, { rule: FROZEN.rule, exit });
    ledger[exit].push(...trades.filter((t) => t.entryTime >= since && t.reason !== 'end of data').map((t): Recorded =>
      ({ symbol: data.symbol, side: t.side, entryTime: t.entryTime, exitTime: t.exitTime, entry: t.entry, stop: t.stop, r: t.r })));
  }
  const days = new Set(ledger.days);
  for (const b of five) if (b.time >= ledger.start) days.add(localClock(b.time, 'IN').day);
  ledger.days = [...days].sort((a, b) => a - b);
}

export function createRecorder(file: string, load: (symbol: string) => Promise<SymbolData>, pause = 1500) {
  let running: Promise<Ledger> | null = null;
  let done = 0;

  const read = async (now: number): Promise<Ledger> => {
    const text = await readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return null;
      throw e;
    });
    if (text === null) return fresh(now);
    let ledger: Ledger;
    // Months of records must not be replaced because of one bad byte.
    try { ledger = JSON.parse(text); } catch { throw new UserError(`The long test file is damaged: ${file}. Move it away to start again.`, 500); }
    if (ledger.version === FROZEN.version) return ledger;
    await rename(file, file.replace(/\.json$/, `-v${ledger.version}.json`));
    return fresh(now);
  };

  const write = async (ledger: Ledger) => {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(`${file}.tmp`, JSON.stringify(ledger));
    await rename(`${file}.tmp`, file);
  };

  const work = async () => {
    const now = Math.floor(Date.now() / 1000);
    const ledger = await read(now);
    const failed: string[] = [];
    done = 0;
    for (const symbol of FROZEN.symbols) {
      try { add(ledger, await load(symbol), now); } catch { failed.push(symbol); }
      done++;
      // Slowly, so the price source does not block us.
      await new Promise((r) => setTimeout(r, pause));
    }
    Object.assign(ledger, { failed, updated: failed.length === FROZEN.symbols.length ? ledger.updated : now });
    await write(ledger);
    return ledger;
  };

  const update = () => (running ??= work().finally(() => (running = null)));
  return {
    update,
    status: async () => ({ ledger: await read(Math.floor(Date.now() / 1000)), running: !!running, done, of: FROZEN.symbols.length }),
    /** Looks once an hour whether a new day can be written down. Waits for the close, so no trade is half done. */
    async tick(now = Math.floor(Date.now() / 1000)) {
      const { minute } = localClock(now, 'IN');
      if (minute >= MARKETS.IN.open && minute < MARKETS.IN.close + 30) return;
      if (now - (await read(now)).updated >= EVERY) await update();
    },
  };
}
