import { COACH_SYSTEM } from './coach.ts';

/** Ready questions, for the built-in AI and for pasting into another one. `hint` is what to add in the notes. */
export const PROMPTS = [
  { id: 'check', label: 'Should I take this trade?', hint: 'For example: I want to buy because it bounced', ask: 'Should this trade be taken? Argue against it first, then for it, then decide. If I wrote my own idea, judge that idea.' },
  { id: 'plan', label: 'Make me a plan now', hint: 'Anything the AI should know (optional)', ask: 'Make an intraday plan: the direction or "wait", entry, stop loss, targets, when to get out, and what would cancel the idea.' },
  { id: 'wait', label: 'Why should I wait?', hint: 'Anything the AI should know (optional)', ask: 'Why may this be a bad moment to trade, and exactly what should I see first?' },
  { id: 'learn', label: 'Teach me this chart', hint: 'What is unclear to you? (optional)', ask: 'I am a beginner. Explain what this chart and these numbers mean, one idea at a time.' },
  { id: 'loss', label: 'Review my losing trade', hint: 'Your entry, stop, exit, and why you took it', ask: 'My trade on this lost. Using my notes, tell me whether it broke a rule or was an ordinary loss, and give me one rule for next time. Do not judge it only by the result. If my notes leave out the entry, stop, exit or reason, say which I should add.' },
  { id: 'risk', label: 'How much can I lose?', hint: 'Your capital, entry and stop', ask: 'With the capital, entry and stop in my notes, show the quantity for a 0.5% risk, what I lose if the stop is hit, and what ten losses in a row would do. If one is missing, say which I should add and do not guess it.' },
  { id: 'exit', label: 'I am in a trade. What now?', hint: 'Your entry, stop and quantity', ask: 'I am in the trade in my notes. Tell me calmly when to hold, when to close half and when to get out, without moving the stop further away. If my entry or stop is missing, say so and do not guess it.' },
] as const;

export type PromptId = (typeof PROMPTS)[number]['id'];

/** An unknown question gets the first one. */
export const askFor = (id: unknown): string => (PROMPTS.find((p) => p.id === id) ?? PROMPTS[0]).ask;

export function buildPrompt(id: PromptId, context: string, language: string): string {
  return `${COACH_SYSTEM}\n\nAnswer in ${language}.\n\n<data>\n${context || 'No numbers loaded; ask me for them.'}\n</data>\n\n${askFor(id)}`;
}
