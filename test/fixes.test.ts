import test from 'node:test';
import assert from 'node:assert/strict';
import { candidates, shortName } from '../shared/symbols.ts';
import { tradingViewUrl, tradingViewWidgetUrl } from '../shared/links.ts';
import { journalCsv } from '../shared/journal.ts';
import { parseReport } from '../shared/coach.ts';
import { aiProvider, coach } from '../server/ai.ts';
import { searchSymbols } from '../server/providers.ts';

const report = {
  verdict: 'wait', confidence: 'low', summary: 's', observations: [], bull_case: [], bear_case: [],
  entry: '', stop: '', targets: [], invalidation: 'i', do: ['a'], dont: ['b'], risk_note: 'r',
};

test('common Indian index names find the index', () => {
  assert.deepEqual(candidates('nifty', 'IN'), ['^NSEI']);
  assert.deepEqual(candidates('Bank Nifty', 'IN'), ['^NSEBANK']);
  assert.deepEqual(candidates('SENSEX', 'US'), ['^BSESN']);
});

test('a bare name tries the chosen market first, then the other', () => {
  assert.deepEqual(candidates('reliance', 'IN'), ['RELIANCE.NS', 'RELIANCE']);
  assert.deepEqual(candidates('googl', 'IN'), ['GOOGL.NS', 'GOOGL']);
  assert.deepEqual(candidates('AAPL', 'IN'), ['AAPL', 'AAPL.NS']);
  assert.deepEqual(candidates('reliance', 'US'), ['RELIANCE', 'RELIANCE.NS']);
  assert.deepEqual(candidates('TCS.NS', 'US'), ['TCS.NS']);
});

test('names with spaces go to search, and coins and gold have everyday names', () => {
  assert.deepEqual(candidates('tata motors', 'IN'), []);
  assert.deepEqual(candidates('gold', 'IN'), ['GC=F']);
  assert.deepEqual(candidates('btc-usd', 'US'), ['BTC-USD']);
  assert.equal(shortName('BTC-USD'), 'BTC');
});

test('TradingView links use its own symbol names', () => {
  const url = (s: string) => decodeURIComponent(tradingViewUrl(s).split('symbol=')[1]);
  assert.equal(url('^NSEI'), 'NSE:NIFTY');
  assert.equal(url('^NSEBANK'), 'NSE:BANKNIFTY');
  assert.equal(url('^BSESN'), 'BSE:SENSEX');
  assert.equal(url('M&M.NS'), 'NSE:M_M');
  assert.equal(url('BAJAJ-AUTO.NS'), 'NSE:BAJAJ_AUTO');
  assert.equal(url('BRK-B'), 'BRK.B');
});

test('journal exports one CSV row per trade', () => {
  const lines = journalCsv([{
    id: 'x', symbol: 'M&M.NS', market: 'IN', side: 'long', openedAt: 0, plannedEntry: 100, stopDist: 2, rr: 1.5, qty: 3, costPct: 0.1,
    status: 'closed', entry: 100, exit: 103, exitTime: 60, pct: 2.9, r: 1.45, reason: 'target',
  }]).trim().split('\r\n');
  assert.equal(lines[0], 'opened,symbol,side,qty,status,entry,exit,closed,return_pct,result_r,reason');
  assert.equal(lines[1], '1970-01-01T00:00:00.000Z,M&M.NS,buy,3,closed,100,103,1970-01-01T00:01:00.000Z,2.9,1.45,target');
});

test('a free-model answer is accepted only if it has the full shape', () => {
  assert.equal(parseReport('```json\n' + JSON.stringify(report) + '\n```').verdict, 'wait');
  assert.throws(() => parseReport(JSON.stringify({ ...report, do: 'not a list' })));
  assert.throws(() => parseReport(JSON.stringify({ ...report, verdict: 'buy now' })));
  assert.throws(() => parseReport('sorry, no'));
});

test('a free provider is preferred when it is configured', () => {
  assert.equal(aiProvider({ GEMINI_API_KEY: 'k', ANTHROPIC_API_KEY: 'a' }), 'gemini');
  assert.equal(aiProvider({ OLLAMA_MODEL: 'm' }), 'ollama');
  assert.equal(aiProvider({}), 'anthropic');
  assert.equal(aiProvider({ AI_PROVIDER: 'anthropic', GEMINI_API_KEY: 'k' }), 'anthropic');
});

async function withFetch(reply: unknown, run: (calls: { url: string; init: any }[]) => Promise<void>, status = 200) {
  const real = globalThis.fetch;
  const calls: { url: string; init: any }[] = [];
  globalThis.fetch = (async (url: any, init: any) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(reply), { status });
  }) as typeof fetch;
  try {
    await run(calls);
  } finally {
    globalThis.fetch = real;
  }
}

test('Gemini gets the image and its answer is read', async () => {
  const reply = { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(report) }] } }] };
  await withFetch(reply, async (calls) => {
    const out = await coach({ image: { type: 'image/png', data: 'aGk=' } }, { GEMINI_API_KEY: 'k' });
    assert.equal(out.verdict, 'wait');
    assert.match(calls[0].url, /generativelanguage.*generateContent$/);
    assert.equal(calls[0].init.headers['x-goog-api-key'], 'k');
    assert.equal(JSON.parse(calls[0].init.body).contents[0].parts[0].inlineData.data, 'aGk=');
  });
});

test('Gemini free-limit errors are explained', async () => {
  await withFetch({ error: {} }, async () => {
    await assert.rejects(coach({ context: 'x' }, { GEMINI_API_KEY: 'k' }), /free limit/);
  }, 429);
});

test('a local Ollama model works without any key', async () => {
  await withFetch({ done_reason: 'stop', message: { content: JSON.stringify(report) } }, async (calls) => {
    await coach({ context: 'x' }, { OLLAMA_MODEL: 'some-vision-model' });
    assert.equal(calls[0].url, 'http://localhost:11434/api/chat');
    assert.equal(JSON.parse(calls[0].init.body).stream, false);
  });
});

test('name search keeps only NSE, BSE, US, coin and futures listings', async () => {
  const quotes = [
    { symbol: 'TMPV.NS', shortname: 'Tata PV', exchange: 'NSI', quoteType: 'EQUITY' },
    { symbol: 'TTM.MX', shortname: 'Mexico', exchange: 'MEX', quoteType: 'EQUITY' },
    { symbol: 'AAPL', shortname: 'Apple', exchange: 'NMS', quoteType: 'EQUITY' },
    { symbol: 'X-USD', shortname: 'coin', exchange: 'CCC', quoteType: 'CRYPTOCURRENCY' },
  ];
  await withFetch({ quotes }, async () => {
    assert.deepEqual((await searchSymbols('tata motors')).map((r) => r.symbol), ['TMPV.NS', 'AAPL', 'X-USD']);
  });
});

test('the TradingView widget uses BSE for Indian stocks and skips NSE indices', () => {
  const symbol = (s: string) => JSON.parse(decodeURIComponent(tradingViewWidgetUrl(s, 'dark')!.split('#')[1])).symbol;
  assert.equal(symbol('RELIANCE.NS'), 'BSE:RELIANCE');
  assert.equal(symbol('^BSESN'), 'BSE:SENSEX');
  assert.equal(symbol('AAPL'), 'AAPL');
  assert.equal(tradingViewWidgetUrl('^NSEI', 'dark'), null);
});
