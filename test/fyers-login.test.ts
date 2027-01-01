import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appIdHash, loginUrl, readAuthCode, setEnv } from '../server/fyers-login.ts';

test('Fyers login address and hash follow their documented format', () => {
  const url = new URL(loginUrl('AB12-100', 'https://example.test/cb', 'xyz'));
  assert.equal(url.searchParams.get('client_id'), 'AB12-100');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.match(appIdHash('AB12-100', 'secret'), /^[0-9a-f]{64}$/);
});

test('only the reply to this login is accepted', () => {
  assert.equal(readAuthCode(' https://example.test/cb?auth_code=abc&state=xyz ', 'xyz'), 'abc');
  assert.throws(() => readAuthCode('https://example.test/cb?auth_code=abc&state=old', 'xyz'), /older login/);
  assert.throws(() => readAuthCode('not an address', 'xyz'), /auth_code/);
});

test('saving the token changes only its own line', () => {
  assert.equal(setEnv('A=1\r\nFYERS_ACCESS_TOKEN=old\r\nB=2\r\n', 'FYERS_ACCESS_TOKEN', 'new').replaceAll('\r', ''), 'A=1\nFYERS_ACCESS_TOKEN=new\nB=2\n');
  assert.equal(setEnv('A=1', 'T', '2'), 'A=1\nT=2\n');
  assert.equal(setEnv('', 'T', '2'), 'T=2\n');
});

test('the token check names what is missing', async () => {
  const { missing } = await import('../server/check-tokens.ts');
  assert.deepEqual(missing(['A', 'B'], { A: 'x', B: '  ' }), ['B']);
});

test('a trade older than the price history is closed, a recent one is not', async () => {
  const { settle } = await import('../shared/journal.ts');
  const trade = { id: '1', symbol: 'BTC-USD', market: 'GL' as const, side: 'long' as const, openedAt: 0, plannedEntry: 1, stopDist: 1, rr: 2, qty: 1, costPct: 0 };
  const bars = [{ time: 30 * 86400, open: 1, high: 1, low: 1, close: 1, volume: 0 }];
  assert.equal(settle(trade, bars, 31 * 86400).reason, 'expired');
  assert.equal(settle({ ...trade, openedAt: 29 * 86400 }, bars, 31 * 86400).status, 'pending');
});

test('a Fyers error inside a normal reply is reported, not used as data', async () => {
  const { brokerBars } = await import('../server/brokers.ts');
  const real = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({ s: 'error', code: -16, message: 'bad token' })) as typeof fetch;
  try {
    await assert.rejects(brokerBars('fyers', '^NSEI', 60, { FYERS_APP_ID: 'a', FYERS_ACCESS_TOKEN: 'b' }), /refused the token/);
  } finally {
    globalThis.fetch = real;
  }
});

test('candle countdown and live ticks line up with the session', async () => {
  const { resample, secondsToClose } = await import('../shared/resample.ts');
  const ist = (hms: string) => Date.parse(`2027-01-04T${hms}+05:30`) / 1000;
  assert.equal(secondsToClose(5, 'IN', ist('09:17:30')), 150);
  assert.equal(secondsToClose(60, 'IN', ist('15:20:00')), 600);
  assert.equal(secondsToClose(5, 'IN', ist('15:30:00')), null);
  const tick = { time: ist('15:05:20'), open: 1, high: 1, low: 1, close: 1, volume: 0 };
  assert.equal(resample([tick], 5, 'IN')[0].time, ist('15:05:00'));
});

test('the list summary counts every trade once', async () => {
  const { summarize } = await import('../shared/backtest.ts');
  const report = (pcts: number[], totalPct: number) => ({ trades: pcts.map((pct) => ({ pct, r: pct })), totalPct, buyHoldPct: 0 }) as any;
  assert.deepEqual(summarize([report([1, -1, -1], -1), report([1], 1)]), { symbols: 2, trades: 4, winRate: 50, avgR: 0, profitable: 1, beatHolding: 1 });
});
