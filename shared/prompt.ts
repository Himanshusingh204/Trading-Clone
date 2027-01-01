import { COACH_SYSTEM } from './coach.ts';

/** Ready questions to paste into ChatGPT or any other AI chat. */
export const PROMPTS = [
  { id: 'plan', label: 'Make me a plan now', ask: 'Make an intraday plan from these numbers: the direction or "wait", entry, stop loss, two targets, when to exit, and what would cancel the idea.' },
  { id: 'check', label: 'Should I take this trade?', ask: 'Argue against this trade first, then for it, then give a clear take or skip with the reason.' },
  { id: 'loss', label: 'Review my losing trade', ask: 'My trade on this went wrong. Ask me what I did, then tell me which mistake it was and one rule for next time.' },
  { id: 'learn', label: 'Teach me this chart', ask: 'I am a beginner. Explain what these numbers mean in very simple words, one idea at a time.' },
  { id: 'wait', label: 'Why should I wait?', ask: 'Explain in simple words why this may be a bad moment to trade, and exactly what I should wait to see first.' },
  { id: 'risk', label: 'How much can I lose?', ask: 'Ask me for my capital, then show the quantity for a 1% risk with this entry and stop, what I lose if the stop is hit, and what ten losses in a row would do.' },
  { id: 'exit', label: 'I am in a trade. What now?', ask: 'Ask me for my entry, stop and quantity. Then tell me calmly when to hold, when to close half and when to get out, without moving the stop further away.' },
] as const;

export type PromptId = (typeof PROMPTS)[number]['id'];

export function buildPrompt(id: PromptId, context: string, language: string): string {
  const { ask } = PROMPTS.find((p) => p.id === id)!;
  return `${COACH_SYSTEM}\n\nAnswer in ${language}.\n\n<data>\n${context || 'No numbers loaded; ask me for them.'}\n</data>\n\n${ask}`;
}
