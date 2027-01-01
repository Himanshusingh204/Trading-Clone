import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brokerBars, ranges } from '../server/brokers.ts';

test('date ranges cover the period without gaps or overlap', () => {
  const now = Date.parse('2027-01-01T06:00:00Z');
  assert.deepEqual(ranges(4, 2, now), [['2026-12-29', '2026-12-30'], ['2026-12-31', '2027-01-01']]);
});

test('Fyers candles are read, sorted and de-duplicated', async (t) => {
  const seen: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    seen.push(`${(init.headers as Record<string, string>).Authorization} ${url}`);
    return new Response(JSON.stringify({ s: 'ok', candles: [[200, 2, 3, 1, 2, 10], [100, 1, 2, 1, 2, 5]] }));
  });
  const { bars } = await brokerBars('fyers', 'SBIN.NS', 5, { FYERS_APP_ID: 'a', FYERS_ACCESS_TOKEN: 'b' });
  assert.deepEqual(bars.map((b) => b.time), [100, 200]);
  assert.match(seen[0], /^a:b .*symbol=NSE%3ASBIN-EQ&resolution=5/);
});

test('Upstox index candles are read and a dead token is explained', async (t) => {
  let status = 200;
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ data: { candles: [['2027-01-01T09:15:00+05:30', 1, 2, 1, 2, 5, 0]] } }), { status }));
  const { bars } = await brokerBars('upstox', '^NSEI', 5, { UPSTOX_TOKEN: 't' });
  assert.equal(bars[0].time, Date.parse('2027-01-01T03:45:00Z') / 1000);
  status = 401;
  await assert.rejects(brokerBars('upstox', '^NSEBANK', 5, { UPSTOX_TOKEN: 't' }), /expired/);
  await assert.rejects(brokerBars('upstox', 'AAPL', 5, { UPSTOX_TOKEN: 't' }), /NSE/);
});
