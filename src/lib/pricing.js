/**
 * Per-token pricing (USD). Kept in one editable map so rates are easy to
 * update without touching call sites. Prices are per 1 token.
 *
 * Sources (as of mid-2025; update as vendors change pricing):
 *  - OpenAI text-embedding-3-small: $0.02 / 1M tokens
 *  - Groq llama-3.3-70b-versatile: $0.59 / 1M input, $0.79 / 1M output
 */
export const PRICING = {
  'text-embedding-3-small': { input: 0.02 / 1_000_000, output: 0 },
  'llama-3.3-70b-versatile': { input: 0.59 / 1_000_000, output: 0.79 / 1_000_000 },
};

/** Compute USD cost for a call. Unknown models cost 0 (logged as such). */
export function computeCost(model, promptTokens = 0, completionTokens = 0) {
  const rate = PRICING[model];
  if (!rate) return 0;
  return promptTokens * rate.input + completionTokens * rate.output;
}
