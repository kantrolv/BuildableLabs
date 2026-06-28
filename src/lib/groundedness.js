import { chatComplete } from './groq.js';

/**
 * Groundedness self-check (the second hallucination signal).
 *
 * After the main answer is generated, we make ONE cheap extra Groq call that
 * passes (answer + retrieved context) and asks: what fraction of the claims in
 * the answer are directly supported by the context? A strict 0..1 number.
 * A confidently-worded but unsupported answer (the classic hallucination) gets
 * a low score here even when retrieval looked fine.
 */
const SYSTEM = `You are a strict fact-checker. You are given CONTEXT passages and an ANSWER.
Output a single number between 0 and 1 (inclusive) representing the fraction of factual
claims in the ANSWER that are DIRECTLY supported by the CONTEXT.
1 = every claim is supported by the context.
0 = no claim is supported (or the answer contradicts the context).
Judge ONLY against the context, not your own knowledge.
Output ONLY the number, nothing else.`;

/** Pull the first 0..1 float out of the model's reply; null if unparseable. */
function parseScore(text = '') {
  const m = text.match(/(\d*\.?\d+)/);
  if (!m) return null;
  const n = Number(m[1]);
  if (Number.isNaN(n)) return null;
  return Math.max(0, Math.min(1, n));
}

export async function scoreGroundedness(answer, contextText) {
  const out = await chatComplete(
    [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: `CONTEXT:\n${contextText}\n\nANSWER:\n${answer}\n\nScore:` },
    ],
    { temperature: 0, maxTokens: 8 },
  );
  return { score: parseScore(out.content), usage: out.usage };
}
