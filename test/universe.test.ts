import test from 'node:test';
import assert from 'node:assert/strict';
import { LISTS } from '../shared/universe.ts';
import { marketOf } from '../shared/markets.ts';
import { SYMBOL_RE, getQuotes } from '../server/providers.ts';

test('every listed symbol is valid, unique in its list and in the right market', () => {
  for (const [market, lists] of Object.entries(LISTS)) {
    for (const [name, symbols] of Object.entries(lists)) {
      assert.equal(new Set(symbols).size, symbols.length, name);
      for (const s of symbols) {
        assert.match(s, SYMBOL_RE);
        assert.equal(marketOf(s), market, s);
      }
    }
  }
  assert.equal(LISTS.IN['NIFTY 50'].length, 50);
});

test('quotes are fetched twenty at a time and bad rows are skipped', async () => {
  const real = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (url: any) => {
    calls.push(String(url));
    // Daily closes for shares; futures only have the previous close.
    const rows = String(url).includes('range=5d') ? { S0: { timestamp: [0, 86400], close: [100, 90], chartPreviousClose: 50 }, GOLD: {} } : { GOLD: { fulldayPrice: 110, chartPreviousClose: 100 }, BAD: {} };
    return new Response(JSON.stringify(rows));
  }) as typeof fetch;
  try {
    const quotes = await getQuotes(Array.from({ length: 45 }, (_, i) => `S${i}`));
    // Three calls for daily closes, then three for the 44 without them.
    assert.equal(calls.length, 6);
    assert.deepEqual(Object.keys(quotes), ['S0', 'GOLD']);
    assert.equal(quotes.S0.pct.toFixed(2), '-10.00');
    assert.equal(quotes.GOLD.pct.toFixed(2), '10.00');
  } finally {
    globalThis.fetch = real;
  }
});

test('coin prices come from Binance, like their charts', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: any) => {
    assert.match(String(url), /binance/);
    return new Response(JSON.stringify([{ symbol: 'BTCUSDT', lastPrice: '97', openPrice: '100' }]));
  }) as typeof fetch;
  try {
    assert.equal((await getQuotes(['BTC-USD']))['BTC-USD'].pct.toFixed(2), '-3.00');
  } finally {
    globalThis.fetch = real;
  }
});
