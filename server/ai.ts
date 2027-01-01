import Anthropic from '@anthropic-ai/sdk';
import { COACH_SCHEMA, COACH_SYSTEM, LANGUAGES, coachPrompt, parseReport, type CoachReport } from '../shared/coach.ts';
import { UserError } from './providers.ts';
import { claudeCli, hasClaudeCli } from './claude-cli.ts';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

export interface CoachRequest {
  image?: { type: string; data: string };
  note?: string;
  context?: string;
  language?: string;
}

const NO_CREDENTIALS = 'AI is not set up. For free, add GEMINI_API_KEY to .env and restart (see .env.example). You can also use "Copy AI prompt".';

type Env = Record<string, string | undefined>;
export type AiProvider = 'gemini' | 'ollama' | 'anthropic' | 'claude-cli';

/** Free options win when configured; AI_PROVIDER overrides. */
export function aiProvider(env: Env = process.env): AiProvider {
  const forced = env.AI_PROVIDER;
  if (forced === 'gemini' || forced === 'ollama' || forced === 'anthropic' || forced === 'claude-cli') return forced;
  return env.GEMINI_API_KEY ? 'gemini' : env.OLLAMA_MODEL ? 'ollama' : env.ANTHROPIC_API_KEY || env !== process.env || !hasClaudeCli() ? 'anthropic' : 'claude-cli';
}

/** Whether a key or local model is configured (an `ant auth login` profile is not detected). */
export const aiReady = (env: Env = process.env) =>
  !!(env.GEMINI_API_KEY || env.OLLAMA_MODEL || env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN) || aiProvider(env) === 'claude-cli';

interface Ask { image?: { type: string; data: string }; prompt: string }

async function postJson(url: string, headers: Record<string, string>, body: unknown, timeout: number, unreachable: string) {
  const res = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
  }).catch(() => {
    throw new UserError(unreachable, 502);
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
}

async function gemini({ image, prompt }: Ask, env: Env): Promise<string> {
  if (!env.GEMINI_API_KEY) throw new UserError(NO_CREDENTIALS, 503);
  const model = env.GEMINI_MODEL || 'gemini-3.8-flash';
  const { status, json } = await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { 'x-goog-api-key': env.GEMINI_API_KEY },
    {
      systemInstruction: { parts: [{ text: COACH_SYSTEM }] },
      contents: [{ role: 'user', parts: [...(image ? [{ inlineData: { mimeType: image.type, data: image.data } }] : []), { text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', responseJsonSchema: COACH_SCHEMA },
    },
    120_000, 'Could not reach Google. Check your internet connection.',
  );
  if (status === 429) throw new UserError('Gemini free limit reached. Wait a minute, or try tomorrow if the daily limit is used up.', 429);
  if (status !== 200) throw new UserError(`Gemini refused the request: ${json.error?.message ?? status}`, 502);
  const candidate = json.candidates?.[0];
  if (candidate?.finishReason !== 'STOP') throw new UserError('The AI gave no complete answer. Try again.', 502);
  return (candidate.content?.parts ?? []).filter((p: any) => !p.thought).map((p: any) => p.text ?? '').join('');
}

async function ollama({ image, prompt }: Ask, env: Env): Promise<string> {
  if (!env.OLLAMA_MODEL) throw new UserError('Set OLLAMA_MODEL in .env to a vision model you have pulled.', 503);
  const { status, json } = await postJson(
    'http://localhost:11434/api/chat', {},
    {
      model: env.OLLAMA_MODEL, stream: false, format: COACH_SCHEMA,
      messages: [{ role: 'system', content: COACH_SYSTEM }, { role: 'user', content: prompt, ...(image ? { images: [image.data] } : {}) }],
    },
    // A local model on an ordinary PC can take several minutes.
    600_000, 'Ollama is not running. Start it and try again.',
  );
  if (status !== 200) throw new UserError(`Ollama: ${json.error ?? status}`, 502);
  return json.message?.content ?? '';
}

export async function coach(req: CoachRequest, env: Env = process.env): Promise<CoachReport> {
  const { image } = req;
  const note = String(req.note ?? '').slice(0, 2000);
  const context = String(req.context ?? '').slice(0, 4000);
  const language = LANGUAGES.find((l) => l === req.language) ?? 'English';
  if (!image && !context) throw new UserError('Add a chart image or load a symbol first.');
  if (image && (!IMAGE_TYPES.includes(image.type as ImageType) || !/^[A-Za-z0-9+/=]+$/.test(image.data))) {
    throw new UserError('Use a PNG, JPEG, WebP or GIF image.');
  }

  const ask: Ask = { image, prompt: coachPrompt(note, context, language) };
  const provider = aiProvider(env);
  const answer = provider === 'claude-cli' ? await claudeCli(ask.prompt, ask.image, env.AI_MODEL) : provider === 'gemini' ? await gemini(ask, env) : provider === 'ollama' ? await ollama(ask, env) : await claude(ask, env);
  try {
    return parseReport(answer);
  } catch {
    throw new UserError('The AI answer could not be read. Try again.', 502);
  }
}

async function claude({ image, prompt }: Ask, env: Env): Promise<string> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (image) {
    content.push({ type: 'image', source: { type: 'base64', media_type: image.type as ImageType, data: image.data } });
  }
  content.push({ type: 'text', text: prompt });

  let response: Anthropic.Beta.BetaMessage;
  try {
    const client = new Anthropic();
    response = await client.beta.messages.create({
      model: env.AI_MODEL || 'claude-opus-5-6',
      max_tokens: 16000,
      system: COACH_SYSTEM,
      messages: [{ role: 'user', content }],
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: COACH_SCHEMA } },
      // If a safety check declines, the API retries on a fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) throw new UserError(NO_CREDENTIALS, 503);
    if (error instanceof Anthropic.RateLimitError) throw new UserError('AI rate limit reached. Try again shortly.', 429);
    if (error instanceof Anthropic.APIError) throw new UserError(`AI request failed: ${error.message}`, 502);
    if (error instanceof Error && /authentication|apiKey|credential/i.test(error.message)) {
      throw new UserError(NO_CREDENTIALS, 503);
    }
    throw error;
  }

  if (response.stop_reason === 'refusal') throw new UserError('The AI declined to review this input.', 422);
  if (response.stop_reason !== 'end_turn') throw new UserError('The AI answer was incomplete. Try again.', 502);
  const answer = response.content.find((b) => b.type === 'text')?.text;
  if (!answer) throw new UserError('The AI sent an empty answer. Try again.', 502);
  return answer;
}
