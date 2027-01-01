/**
 * AI through the official `claude` command on this PC, using its own login. No key or token is
 * read by this app. It runs with every tool switched off, so text in a chart cannot make it act.
 */
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { COACH_SCHEMA, COACH_SYSTEM } from '../shared/coach.ts';
import { UserError } from './errors.ts';

let found: boolean | undefined;
export const hasClaudeCli = () => (found ??= spawnSync('claude', ['--version'], { timeout: 10_000 }).status === 0);

const EFFORTS = ['low', 'medium', 'high'] as const;
/** Low answers in about half the time, and was as careful in our trial. AI_EFFORT changes it. */
export const aiEffort = (wanted = process.env.AI_EFFORT) => EFFORTS.find((e) => e === wanted) ?? 'low';

export const cliArgs = (model?: string) => [
  '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
  '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--effort', aiEffort(), '--no-session-persistence',
  '--system-prompt', COACH_SYSTEM, '--json-schema', JSON.stringify(COACH_SCHEMA),
  ...(model ? ['--model', model] : []),
];

/** The answer is in the last "result" line of the output. */
export function readCliOutput(output: string): string {
  for (const line of output.trim().split('\n').reverse()) {
    let event: any;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type !== 'result') continue;
    if (event.is_error) throw new UserError(`Claude could not answer: ${String(event.result ?? event.subtype).slice(0, 200)}`, 502);
    return event.structured_output ? JSON.stringify(event.structured_output) : String(event.result ?? '');
  }
  throw new UserError('Claude gave no answer. Run `claude` once in a terminal to check you are logged in.', 502);
}

export function claudeCli(prompt: string, image: { type: string; data: string } | undefined, model?: string): Promise<string> {
  const content = [
    ...(image ? [{ type: 'image', source: { type: 'base64', media_type: image.type, data: image.data } }] : []),
    { type: 'text', text: prompt },
  ];
  // Without these, a server started from inside Claude Code looks like a nested session.
  const env = { ...process.env };
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_ENTRYPOINT;
  return new Promise((resolve, reject) => {
    const child = spawn('claude', cliArgs(model), { cwd: tmpdir(), env, windowsHide: true, timeout: 180_000 });
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.resume();
    child.on('error', () => reject(new UserError('The claude command could not be started.', 503)));
    child.on('close', () => {
      try { resolve(readCliOutput(out)); } catch (error) { reject(error); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`);
  });
}
