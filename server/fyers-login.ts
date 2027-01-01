// `npm run fyers-login`: gets today's Fyers access token and saves it in .env.
// You log in on Fyers' own page; this never sees your Fyers password or PIN.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';

const HOST = 'https://api-t1.fyers.in/api/v3';
const DEFAULT_REDIRECT = 'https://trade.fyers.in/api-login/redirect-uri/index.html';

export const appIdHash = (appId: string, secret: string) => createHash('sha256').update(`${appId}:${secret}`).digest('hex');

export const loginUrl = (appId: string, redirect: string, state: string) =>
  `${HOST}/generate-authcode?${new URLSearchParams({ client_id: appId, redirect_uri: redirect, response_type: 'code', state })}`;

/** Takes the whole address the browser ended on after logging in. */
export function readAuthCode(pasted: string, state: string): string {
  const query = URL.parse(pasted.trim())?.searchParams;
  const code = query?.get('auth_code');
  if (!code) throw new Error('That address has no auth_code. Copy the whole address from the browser after logging in.');
  if (query!.get('state') !== state) throw new Error('That address belongs to an older login. Run the command again.');
  return code;
}

/** Replaces one setting in the .env text, or adds it, leaving every other line as it was. */
export function setEnv(text: string, name: string, value: string): string {
  const line = `${name}=${value}`;
  const existing = new RegExp(`^${name}=.*$`, 'm');
  if (existing.test(text)) return text.replace(existing, () => line);
  return `${text}${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`;
}

async function main() {
  const { FYERS_APP_ID: appId, FYERS_SECRET: secret, FYERS_REDIRECT: redirect = DEFAULT_REDIRECT } = process.env;
  if (!appId || !secret) throw new Error('First add FYERS_APP_ID and FYERS_SECRET to the .env file, then run this again.');

  const state = randomBytes(8).toString('hex');
  console.log(`\n1. Open this address in your browser and log in to Fyers:\n\n${loginUrl(appId, redirect, state)}\n`);
  console.log('2. After logging in, copy the whole address from the browser\'s address bar.\n');
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const pasted = await terminal.question('3. Paste it here and press Enter:\n');
  terminal.close();

  const res = await fetch(`${HOST}/validate-authcode`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grant_type: 'authorization_code', appIdHash: appIdHash(appId, secret), code: readAuthCode(pasted, state) }),
    signal: AbortSignal.timeout(15_000),
  });
  const reply = (await res.json().catch(() => ({}))) as { access_token?: string; message?: string };
  if (!reply.access_token) throw new Error(`Fyers did not give a token: ${reply.message || `status ${res.status}`}`);

  const env = existsSync('.env') ? readFileSync('.env', 'utf8') : '';
  writeFileSync('.env', setEnv(env, 'FYERS_ACCESS_TOKEN', reply.access_token));
  console.log('\nDone. The token is saved in .env. Restart the app, then choose Fyers under Settings > Price data.');
  console.log('The token stops working at 6:30 AM, so run this again each trading day.');
}

if (import.meta.main) {
  await main().catch((error: Error) => {
    console.error(`\n${error.message}`);
    process.exitCode = 1;
  });
}
