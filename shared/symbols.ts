import { DEFAULT_SYMBOLS } from './markets.ts';
import type { MarketId } from './types.ts';

const INDICES: Record<string, string> = {
  NIFTY: '^NSEI', NIFTY50: '^NSEI', BANKNIFTY: '^NSEBANK', NIFTYBANK: '^NSEBANK', SENSEX: '^BSESN',
};

/** Everyday names for coins and commodities. */
const ALIASES: Record<string, string> = {
  GOLD: 'GC=F', SILVER: 'SI=F', CRUDE: 'CL=F', CRUDEOIL: 'CL=F', COPPER: 'HG=F', NATURALGAS: 'NG=F',
  BTC: 'BTC-USD', BITCOIN: 'BTC-USD', ETH: 'ETH-USD', ETHEREUM: 'ETH-USD',
};

/** Exchange symbols worth trying for what someone typed, best first. Empty means "search by name". */
export function candidates(text: string, market: MarketId): string[] {
  const typed = text.trim().toUpperCase();
  const key = typed.replace(/\s+/g, '');
  const index = INDICES[key] ?? ALIASES[key];
  if (index) return [index];
  if (!typed || /\s/.test(typed)) return [];
  if (/[.^=]|-USD$/.test(typed)) return [typed];
  const nse = `${typed}.NS`;
  return market === 'IN' && !DEFAULT_SYMBOLS.US.includes(typed) ? [nse, typed] : [typed, nse];
}

const NAMES: Record<string, string> = { 'GC=F': 'GOLD', 'SI=F': 'SILVER', 'CL=F': 'CRUDE OIL', 'HG=F': 'COPPER', 'NG=F': 'NATURAL GAS', 'PL=F': 'PLATINUM', '^NSEI': 'NIFTY 50', '^NSEBANK': 'BANK NIFTY', '^BSESN': 'SENSEX' };

/** What to call a symbol on screen. */
export const shortName = (symbol: string) => NAMES[symbol] ?? symbol.replace(/\.NS$|-USD$/, '');
