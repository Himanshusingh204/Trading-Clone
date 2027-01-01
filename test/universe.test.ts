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
    return new Response(JSON.stringify({ AAPL: { fulldayPrice: 110, chartPreviousClose: 100 }, BAD: {} }));
  }) as typeof fetch;
  try {
    const quotes = await getQuotes(Array.from({ length: 45 }, (_, i) => `S${i}`));
    assert.equal(calls.length, 3);
    assert.deepEqual(Object.keys(quotes), ['AAPL']);
    assert.equal(quotes.AAPL.pct.toFixed(2), '10.00');
  } finally {
    globalThis.fetch = real;
  }
});
