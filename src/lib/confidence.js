/**
 * Confidence / hallucination detection.
 *
 * Phase 4 (this file): retrieval confidence + explicit-refusal detection.
 * Phase 5 extends this with a groundedness self-check and the min() blend.
 *
 * Signals:
 *  - retrievalScore: best chunk's cosine similarity (0..1) from match_chunks.
 *    Below the retrieval threshold => the docs likely don't cover the question.
 *  - refusal: the model said some variant of "I don't know" => treat as low.
 */
const REFUSAL_RE = /\b(i don'?t know|i do not know|cannot answer|can'?t answer|no (relevant )?information|not (mentioned|provided|available|found|contained)|insufficient (context|information))\b/i;

export function detectRefusal(answer = '') {
  return REFUSAL_RE.test(answer);
}

export function computeConfidence({ retrievalScore = 0, answer = '', thresholds }) {
  const refused = detectRefusal(answer);
  const normalizedRetrieval = Math.max(0, Math.min(1, retrievalScore));

  // Phase 4 confidence is retrieval-only; Phase 5 will blend in groundedness.
  const confidence = refused ? Math.min(normalizedRetrieval, 0.2) : normalizedRetrieval;
  const lowConfidence = refused || retrievalScore < thresholds.retrievalThreshold;

  return {
    confidence,
    retrievalScore: normalizedRetrieval,
    groundedness: null, // filled in Phase 5
    lowConfidence,
    refused,
  };
}
