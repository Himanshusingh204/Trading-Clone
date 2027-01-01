import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { gzip } from 'node:zlib';
import { brokerReady } from './brokers.ts';
import { aiProvider, aiReady, coach } from './ai.ts';
import type { createRecorder } from './recorder.ts';
import { UserError, getSymbol, getLatest, getQuotes, searchSymbols, type ProviderId } from './providers.ts';

const MAX_BODY = 8 * 1024 * 1024;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json',
};
const HEADERS = {
  // Styles need 'unsafe-inline' for the chart library; scripts are same-origin only.
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; connect-src 'self' wss://data-stream.binance.vision; frame-src https://www.tradingview-widget.com; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex',
};

/** Loopback, private-network addresses and .local names only: blocks DNS-rebinding pages. */
const HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\]|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|[a-z0-9-]+\.local)(:\d+)?$/i;

export interface Options {
  root: string;
  provider: ProviderId;
  /** Required from every API caller when set (LAN mode). */
  accessKey?: string;
  /** One extra host name the app may be opened as, such as a Tailscale name. */
  allowedHost?: string;
  /** The long test. Left out on a public host, where files do not last. */
  recorder?: ReturnType<typeof createRecorder>;
  /** Certificate and private key (PEM); serves HTTPS when given. */
  tls?: { cert: Buffer | string; key: Buffer | string };
}

/** Candle replies run to a megabyte; gzip makes them several times smaller on a phone. */
function reply(res: ServerResponse, status: number, headers: Record<string, string>, body: Buffer) {
  const small = body.length < 1400 || /font|png/.test(headers['Content-Type']) || !/\bgzip\b/.test(String(res.req.headers['accept-encoding']));
  if (small) {
    res.writeHead(status, headers);
    return void res.end(body);
  }
  gzip(body, (error, packed) => {
    res.writeHead(status, error ? headers : { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
    res.end(error ? body : packed);
  });
}

function send(res: ServerResponse, status: number, body: unknown) {
  reply(res, status, { ...HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, Buffer.from(JSON.stringify(body)));
}

function authorised(req: IncomingMessage, key: string): boolean {
  const given = Buffer.from(String(req.headers['x-access-key'] ?? ''));
  const wanted = Buffer.from(key);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

async function readJson(req: IncomingMessage): Promise<any> {
  // Requiring JSON means another website cannot post here without a CORS preflight, which we never allow.
  if (!req.headers['content-type']?.startsWith('application/json')) throw new UserError('Send JSON.', 415);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new UserError('That image is too large. Keep it under 5 MB.', 413);
    chunks.push(chunk);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new UserError('Invalid JSON.');
  }
  if (!body || typeof body !== 'object') throw new UserError('Invalid JSON.');
  return body;
}

export function createApp({ root, provider, accessKey, allowedHost, tls, recorder }: Options) {
  const base = resolve(root);
  let aiBusy = false;
  let aiDay = '';
  let aiUsed = 0;

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      // Says only that the server is up. A host asks this under its own name and without the key.
      if (url.pathname === '/api/health') return send(res, 200, { ok: true, time: Math.floor(Date.now() / 1000) });

      const host = req.headers.host ?? '';
      if (!HOST_RE.test(host) && !(allowedHost && host.replace(/:\d+$/, '').toLowerCase() === allowedHost.toLowerCase())) throw new UserError('Unknown host.', 403);

      if (url.pathname.startsWith('/api/')) {
        if (accessKey && !authorised(req, accessKey)) throw new UserError('Access key missing or wrong.', 401);
        if (req.method === 'GET' && url.pathname === '/api/config') return send(res, 200, { provider, ai: aiProvider(), aiReady: aiReady(), brokers: brokerReady(), alpaca: !!(process.env.APCA_API_KEY_ID && process.env.APCA_API_SECRET_KEY) });
        if (req.method === 'GET' && url.pathname === '/api/quotes') return send(res, 200, await getQuotes((url.searchParams.get('symbols') ?? '').split(',')));
        if (req.method === 'GET' && url.pathname === '/api/latest') return send(res, 200, await getLatest(url.searchParams.get('symbol') ?? '', (url.searchParams.get('source') || provider) as ProviderId));
        if (req.method === 'GET' && url.pathname === '/api/search') return send(res, 200, await searchSymbols(url.searchParams.get('q') ?? ''));
        if (req.method === 'GET' && url.pathname === '/api/candles') {
          const symbol = (url.searchParams.get('symbol') ?? '').toUpperCase();
          const source = (url.searchParams.get('source') ?? provider) as ProviderId;
          if (source === 'demo' && provider !== 'demo') throw new UserError('Made-up demo data is switched off.');
          return send(res, 200, await getSymbol(symbol, source));
        }
        if (url.pathname === '/api/record') {
          if (!recorder) return send(res, 200, null);
          if (req.method === 'POST') {
            await readJson(req);
            // It takes over a minute, so the page asks again for the progress.
            recorder.update().catch((error) => console.error('Long test:', (error as Error).message));
          }
          return send(res, 200, await recorder.status());
        }
        if (req.method === 'POST' && url.pathname === '/api/coach') {
          const body = await readJson(req);
          // One paid request at a time, so a stuck button cannot run up a bill.
          if (aiBusy) throw new UserError('An AI review is already running.', 429);
          const today = new Date().toDateString();
          if (today !== aiDay) [aiDay, aiUsed] = [today, 0];
          const limit = Number(process.env.AI_DAILY_LIMIT) || 50;
          if (++aiUsed > limit) throw new UserError(`The AI limit of ${limit} requests today is used up.`, 429);
          aiBusy = true;
          try {
            return send(res, 200, await coach(body));
          } finally {
            aiBusy = false;
          }
        }
        throw new UserError('Not found.', 404);
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') throw new UserError('Method not allowed.', 405);
      let path = '/index.html';
      try {
        if (url.pathname !== '/') path = decodeURIComponent(url.pathname);
      } catch {
        throw new UserError('Not found.', 404);
      }
      const file = join(base, path);
      if (!file.startsWith(base + sep)) throw new UserError('Not found.', 404);
      const data = await readFile(file).catch(() => null);
      if (!data) throw new UserError('Not found.', 404);
      // Built assets carry a content hash in their name, so they can be kept for good.
      reply(res, 200, { ...HEADERS, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' }, data);
    } catch (error) {
      if (res.headersSent) return res.end();
      if (error instanceof UserError) return send(res, error.status, { error: error.message });
      console.error(error);
      send(res, 500, { error: 'Something went wrong on the server. Check its window for details.' });
    }
  };
  return tls ? createSecureServer(tls, handle) : createServer(handle);
}
