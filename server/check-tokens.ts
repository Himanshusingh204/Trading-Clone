// `npm run check-tokens`: says which keys in .env are filled in and whether the broker ones work.
// It never prints a key or token.
import { brokerBars, brokerReady, type BrokerId } from './brokers.ts';

type Env = Record<string, string | undefined>;

const NEEDS: [label: string, names: string[]][] = [
  ['Upstox', ['UPSTOX_TOKEN']],
  ['Fyers', ['FYERS_APP_ID', 'FYERS_ACCESS_TOKEN']],
  ['Alpaca', ['APCA_API_KEY_ID', 'APCA_API_SECRET_KEY']],
];

export const missing = (names: string[], env: Env) => names.filter((name) => !env[name]?.trim());

async function main() {
  for (const [label, names] of NEEDS) {
    const absent = missing(names, process.env);
    if (absent.length) {
      console.log(`${label}: not set up (add ${absent.join(' and ')} to .env)`);
      continue;
    }
    const id = label.toLowerCase() as BrokerId;
    if (!brokerReady()[id]) {
      console.log(`${label}: keys are filled in (not tested here)`);
      continue;
    }
    // One real, read-only request is the only way to know a token still works.
    await brokerBars(id, '^NSEI', 60).then(
      ({ bars }) => console.log(`${label}: working, newest NIFTY hour candle ${new Date(bars.at(-1)!.time * 1000).toLocaleString()}`),
      (error: Error) => console.log(`${label}: failed. ${error.message}`),
    );
  }
}

if (import.meta.main) await main();
