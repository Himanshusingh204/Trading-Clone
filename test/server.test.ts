import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.ts';

const server = createApp({
  root: fileURLToPath(new URL('../web', import.meta.url)),
  provider: 'demo',
  accessKey: 'secret',
});
let port = 0;

before(() => new Promise<void>((done) => server.listen(0, '127.0.0.1', () => {
  port = (server.address() as AddressInfo).port;
  done();
})));
after(() => void server.close());

function call(path: string, headers: Record<string, string> = {}, method = 'GET', body = '') {
  return new Promise<{ status: number; body: string }>((done, fail) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => done({ status: res.statusCode!, body: text }));
    });
    req.on('error', fail);
    req.end(body);
  });
}
const key = { 'x-access-key': 'secret' };

test('api needs the access key', async () => {
  assert.equal((await call('/api/config')).status, 401);
  assert.equal((await call('/api/config', { 'x-access-key': 'nope' })).status, 401);
  assert.equal((await call('/api/config', key)).status, 200);
});

test('a foreign Host header is refused (DNS rebinding)', async () => {
  assert.equal((await call('/api/config', { ...key, host: 'evil.example' })).status, 403);
});

test('the health check needs no key and answers under any name', async () => {
  const res = await call('/api/health', { host: 'internal.example' });
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(res.body).ok, true);
});

test('files outside the web folder cannot be read', async () => {
  for (const path of ['/../package.json', '/%2e%2e%2fpackage.json', '/..%5cpackage.json']) {
    const res = await call(path);
    assert.equal(res.status, 404, path);
  }
});

test('candles are served and bad symbols rejected', async () => {
  const ok = await call('/api/candles?symbol=RELIANCE.NS', key);
  assert.equal(ok.status, 200);
  const data = JSON.parse(ok.body);
  assert.equal(data.market, 'IN');
  assert.ok(data.five.length > 1000 && data.hour.length > 200);
  assert.equal((await call('/api/candles?symbol=..%2Fetc', key)).status, 400);
});

test('coach refuses non-JSON posts, empty input and wrong image types', async () => {
  assert.equal((await call('/api/coach', key, 'POST', 'x')).status, 415);
  const json = { ...key, 'content-type': 'application/json' };
  assert.equal((await call('/api/coach', json, 'POST', '{}')).status, 400);
  const bad = JSON.stringify({ image: { type: 'text/html', data: 'AAAA' } });
  assert.equal((await call('/api/coach', json, 'POST', bad)).status, 400);
});

test('only the configured extra host name is accepted', async () => {
  const app = createApp({ root: '.', provider: 'demo', allowedHost: 'pc.tail.ts.net', accessKey: 'k' });
  await new Promise<void>((done) => app.listen(0, '127.0.0.1', done));
  const { port } = app.address() as { port: number };
  const status = (host: string) => new Promise<number>((done) => {
    request({ port, path: '/api/config', headers: { host, 'x-access-key': 'k' } }, (res) => { res.resume(); done(res.statusCode!); }).end();
  });
  assert.equal(await status('pc.tail.ts.net'), 200);
  assert.equal(await status('evil.tail.ts.net'), 403);
  app.close();
});

test('broken addresses and empty bodies are refused politely, and large replies are compressed', async () => {
  const app = createApp({ root: '.', provider: 'demo' });
  await new Promise<void>((done) => app.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(app.address() as { port: number }).port}`;
  assert.equal((await fetch(`${url}/%ZZ`)).status, 404);
  assert.equal((await fetch(`${url}/api/coach`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'null' })).status, 400);
  const big = await fetch(`${url}/api/candles?symbol=AAPL`);
  assert.equal(big.headers.get('content-encoding'), 'gzip');
  assert.ok((await big.json()).five.length);
  app.close();
});
