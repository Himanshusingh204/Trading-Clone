import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cliArgs, readCliOutput } from '../server/claude-cli.ts';
import { binanceBars, binancePair } from '../server/binance.ts';

test('the claude command runs with no tools and its last result is read', () => {
  const args = cliArgs();
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.ok(args.includes('--strict-mcp-config'));
  assert.equal(readCliOutput('{"type":"system"}\n{"type":"result","structured_output":{"a":1}}'), '{"a":1}');
  assert.throws(() => readCliOutput('{"type":"result","is_error":true,"result":"limit"}'), /limit/);
  assert.throws(() => readCliOutput(''), /logged in/);
});

test('only coins are read from Binance', () => {
  assert.equal(binancePair('BTC-USD'), 'BTCUSDT');
  assert.equal(binancePair('GC=F'), null);
  assert.equal(binancePair('BRK-B'), null);
});

test('coin pages are asked for together, and finished ones only once', async () => {
  const real = globalThis.fetch;
  const asked: string[] = [];
  let open = 0;
  let most = 0;
  globalThis.fetch = (async (url: any) => {
    asked.push(String(url));
    most = Math.max(most, ++open);
    await new Promise((r) => setTimeout(r, 5));
    open--;
    const q = new URL(String(url)).searchParams;
    const rows = [];
    for (let t = +q.get('startTime')!; t <= Math.min(+q.get('endTime')!, Date.now()); t += 300_000) rows.push([t, '1', '2', '0.5', '1.5', '9']);
    return new Response(JSON.stringify(rows));
  }) as typeof fetch;
  try {
    const first = await binanceBars('TESTUSDT', '5m', 20);
    const pages = asked.length;
    assert.ok(pages >= 6 && most === pages);
    assert.ok(first.every((b, i) => !i || b.time - first[i - 1].time === 300), 'no gap or repeat between pages');
    first[0].close = 99;
    const second = await binanceBars('TESTUSDT', '5m', 20);
    assert.ok(asked.length - pages <= 2);
    assert.equal(second[0].close, 1.5);
  } finally {
    globalThis.fetch = real;
  }
});
