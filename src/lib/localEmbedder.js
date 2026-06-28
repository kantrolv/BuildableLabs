import { pipeline } from '@xenova/transformers';

/**
 * Local, free embeddings via Transformers.js (ONNX, runs in-process).
 *
 * Model: all-MiniLM-L6-v2 → 384-dim, mean-pooled + L2-normalised (good for
 * cosine). We ZERO-PAD each vector to 1536 so it fits the vector(1536) column.
 * Cosine similarity is invariant to shared zero-padding (the extra dims add
 * nothing to either the dot product or the norms), so retrieval scores match
 * the native 384-dim space exactly — no schema change required.
 *
 * Deviation from the locked stack (OpenAI text-embedding-3-small): chosen
 * because the OpenAI account had no quota. Documented in the README.
 */
const MODEL = 'Xenova/all-MiniLM-L6-v2';
const NATIVE_DIM = 384;
const TARGET_DIM = 1536;

let _extractor = null;
async function extractor() {
  if (!_extractor) _extractor = await pipeline('feature-extraction', MODEL);
  return _extractor;
}

function padTo1536(vec) {
  if (vec.length === TARGET_DIM) return vec;
  return [...vec, ...Array(TARGET_DIM - vec.length).fill(0)];
}

/** Rough token estimate (~4 chars/token) purely for usage/metrics display. */
function estimateTokens(texts) {
  return texts.reduce((sum, t) => sum + Math.ceil(t.length / 4), 0);
}

export async function embedBatchLocal(texts) {
  const ext = await extractor();
  const out = await ext(texts, { pooling: 'mean', normalize: true });
  // out is a Tensor; tolist() => number[][] (one row per input).
  const rows = out.tolist();
  const embeddings = rows.map(padTo1536);
  return { embeddings, usage: { tokens: estimateTokens(texts), cost: 0 } };
}

export const localModelName = `${MODEL} (${NATIVE_DIM}d→${TARGET_DIM}d padded)`;
