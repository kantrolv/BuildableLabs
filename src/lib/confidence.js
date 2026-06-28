/**
 * Confidence / hallucination detection (the headline feature).
 *
 * Three signals combined:
 *  - retrievalScore: best chunk's cosine similarity (0..1) from match_chunks.
 *    Below the retrieval threshold => the docs likely don't cover the question.
 *  - groundedness: a 0..1 LLM self-check of whether the answer's claims are
 *    supported by the retrieved context. Catches confident-but-unsupported
 *    answers even when retrieval looked fine. null when not run (e.g. refusal).
 *  - refusal: the model said some variant of "I don't know" => treat as low.
 *
 * Blend: confidence = min(normalizedRetrieval, groundedness). We use min (not
 * an average) deliberately — an answer is only trustworthy if BOTH the right
 * context was found AND the answer stays faithful to it; either failing should
 * drag confidence down rather than be averaged away. low_confidence is set
 * when EITHER threshold is missed or the answer is a refusal.
 */
const REFUSAL_RE = /\b(i don'?t know|i do not know|cannot answer|can'?t answer|no (relevant )?information|not (mentioned|provided|available|found|contained)|insufficient (context|information))\b/i;

export function detectRefusal(answer = '') {
  return REFUSAL_RE.test(answer);
}

export function computeConfidence({ retrievalScore = 0, groundedness = null, answer = '', thresholds }) {
  const refused = detectRefusal(answer);
  const normalizedRetrieval = Math.max(0, Math.min(1, retrievalScore));

  // min() blend: trust requires good retrieval AND a grounded answer.
  // When groundedness wasn't run (null), fall back to retrieval alone.
  const confidence = refused
    ? 0
    : groundedness == null
      ? normalizedRetrieval
      : Math.min(normalizedRetrieval, groundedness);

  const lowConfidence =
    refused ||
    retrievalScore < thresholds.retrievalThreshold ||
    (groundedness != null && groundedness < thresholds.groundednessThreshold);

  return {
    confidence,
    retrievalScore: normalizedRetrieval,
    groundedness,
    lowConfidence,
    refused,
  };
}
