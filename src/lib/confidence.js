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
 * Blend: confidence = 0.4*retrieval + 0.6*groundedness (weighted, groundedness
 * favoured). We moved off a hard min() because min lets one signal dominate:
 * with the local embedder, retrieval cosine scores run low (~0.15-0.25) even
 * for clearly-correct answers, so min() tanked the confidence of well-grounded
 * answers. A weighted blend lets a strongly-grounded answer read as confident
 * despite a modest retrieval score, while still rewarding good retrieval.
 *
 * low_confidence is a SEPARATE safety flag (not just confidence < x): it fires
 * for genuinely untrustworthy answers — a refusal, an answer the groundedness
 * check finds unsupported (< groundednessThreshold), or one where nothing
 * relevant was retrieved at all (retrieval < retrievalThreshold).
 */
const W_RETRIEVAL = 0.4;
const W_GROUNDEDNESS = 0.6;
const REFUSAL_RE = /\b(i don'?t know|i do not know|cannot answer|can'?t answer|no (relevant )?information|not (mentioned|provided|available|found|contained)|insufficient (context|information))\b/i;

export function detectRefusal(answer = '') {
  return REFUSAL_RE.test(answer);
}

export function computeConfidence({ retrievalScore = 0, groundedness = null, answer = '', thresholds }) {
  const refused = detectRefusal(answer);
  const normalizedRetrieval = Math.max(0, Math.min(1, retrievalScore));

  // Weighted blend (groundedness favoured). When groundedness wasn't run
  // (null — i.e. a refusal), confidence is 0.
  const confidence = refused
    ? 0
    : groundedness == null
      ? normalizedRetrieval
      : W_RETRIEVAL * normalizedRetrieval + W_GROUNDEDNESS * groundedness;

  // Safety flag for genuinely untrustworthy answers.
  const lowConfidence =
    refused ||
    (groundedness != null && groundedness < thresholds.groundednessThreshold) ||
    retrievalScore < thresholds.retrievalThreshold;

  return {
    confidence,
    retrievalScore: normalizedRetrieval,
    groundedness,
    lowConfidence,
    refused,
  };
}
