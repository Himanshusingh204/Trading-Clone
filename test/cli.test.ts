import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cliArgs, readCliOutput } from '../server/claude-cli.ts';
import { binancePair } from '../server/binance.ts';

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
