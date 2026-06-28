import OpenAI from 'openai';
import { config, requireEnv } from '../config/env.js';
import { computeCost } from './pricing.js';
import { withRetry } from './retry.js';

let _client = null;
function client() {
  if (_client) return _client;
  _client = new OpenAI({ apiKey: requireEnv(config.openai.apiKey, 'OPENAI_API_KEY') });
  return _client;
}

/**
 * Embed an array of texts in ONE batched request (cheaper + faster than N
 * calls). Returns { embeddings: number[][], usage: {tokens, cost} }.
 * text-embedding-3-small → 1536-dim vectors, matching the vector(1536) column.
 */
export async function embedBatch(texts) {
  const model = config.openai.embeddingModel;
  const res = await withRetry(
    () => client().embeddings.create({ model, input: texts }),
    { label: 'openai.embed' },
  );
  const embeddings = res.data.map((d) => d.embedding);
  const tokens = res.usage?.total_tokens ?? 0;
  return { embeddings, usage: { tokens, cost: computeCost(model, tokens, 0) } };
}

/** Convenience: embed a single string, returns one 1536-dim vector + usage. */
export async function embedOne(text) {
  const { embeddings, usage } = await embedBatch([text]);
  return { embedding: embeddings[0], usage };
}
