import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { getSymbol, type ProviderId } from './providers.ts';
import { createRecorder } from './recorder.ts';

const lan = process.argv.includes('--lan');
const port = Number(process.env.PORT) || 4173;
const provider = (process.env.DATA_PROVIDER || 'yahoo') as ProviderId;
if (provider === 'demo') {
  console.error('Demo data is made up and is not offered. Set DATA_PROVIDER=yahoo in .env.');
  process.exit(1);
}
const root = fileURLToPath(new URL('../dist', import.meta.url));
// Render.com sets this name by itself. Other hosts: set ALLOWED_HOST to the app's public name and HOST to 0.0.0.0.
const hosted = !!(process.env.RENDER_EXTERNAL_HOSTNAME || process.env.HOST);
const allowedHost = process.env.ALLOWED_HOST || process.env.RENDER_EXTERNAL_HOSTNAME || undefined;
if (hosted && !((process.env.ACCESS_KEY ?? '').length >= 12 && allowedHost)) {
  // A random key would change at every restart, and no key would let strangers in.
  console.error('On a public host, set ACCESS_KEY to a long random value (12 characters or more) and ALLOWED_HOST to the public name.');
  process.exit(1);
}
// Anything reachable from outside this computer needs the key.
const accessKey = lan || allowedHost ? process.env.ACCESS_KEY || randomBytes(12).toString('base64url') : undefined;
const { TLS_CERT, TLS_KEY } = process.env;
const scheme = TLS_CERT && TLS_KEY ? 'https' : 'http';

if (!existsSync(root)) {
  console.error('The web app is not built yet. Run: npm start');
  process.exit(1);
}

let tls: { cert: Buffer; key: Buffer } | undefined;
try {
  if (scheme === 'https') tls = { cert: readFileSync(TLS_CERT!), key: readFileSync(TLS_KEY!) };
} catch (error) {
  console.error(`Could not read TLS_CERT or TLS_KEY: ${(error as Error).message}`);
  process.exit(1);
}

// A free host wipes its files, so the long test runs only on your own computer.
const recorder = hosted ? undefined : createRecorder(fileURLToPath(new URL('../records/long-test.json', import.meta.url)), (symbol) => getSymbol(symbol, 'yahoo'));
const tick = () => recorder?.tick().catch((error) => console.error('Long test:', (error as Error).message));
if (recorder) {
  setTimeout(tick, 60_000).unref();
  setInterval(tick, 3600_000).unref();
}

const server = createApp({ root, provider, accessKey, allowedHost, tls, recorder });
server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE'
    ? `Port ${port} is busy. Sangam may already be running: open ${scheme}://localhost:${port}, or set PORT in .env.`
    : `Could not start: ${error.message}`);
  process.exit(1);
});
server.listen(port, hosted ? process.env.HOST || '0.0.0.0' : lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`\nSangam is running (data: ${provider})`);
  // A host keeps its logs, so the key must not be in them.
  if (hosted) return console.log(`  Open https://${allowedHost} and enter your ACCESS_KEY.\n`);
  const hash = accessKey ? `/#key=${accessKey}` : '';
  if (allowedHost) console.log(`  HTTPS name  https://${allowedHost}${hash}`);
  if (!lan) return console.log(`  Open  ${scheme}://localhost:${port}${hash}\n  For your phone, stop this and run: npm run lan\n`);
  // The key sits after '#', which browsers never send to servers or write to logs.
  console.log(`  This computer  ${scheme}://localhost:${port}${hash}`);
  for (const net of Object.values(networkInterfaces()).flat()) {
    // 169.254.x.x is an adapter with no network: a phone cannot reach it.
    if (net?.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) console.log(`  Phone, same Wi-Fi  ${scheme}://${net.address}:${port}${hash}`);
  }
  if (scheme === 'http') console.log('\n  Plain HTTP: use only on a Wi-Fi you trust. README explains HTTPS.\n');
});
