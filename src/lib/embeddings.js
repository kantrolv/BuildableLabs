import { config } from '../config/env.js';
import { embedBatch as embedBatchOpenAI } from './openai.js';
import { embedBatchLocal } from './localEmbedder.js';

/**
 * Provider-agnostic embedding entry point. EMBEDDING_PROVIDER selects the
 * backend ('local' | 'openai'); both return 1536-dim vectors so the rest of
 * the system (and the vector(1536) column) is unchanged. Default: local.
 */
export async function embedBatch(texts) {
  return config.embeddingProvider === 'openai'
    ? embedBatchOpenAI(texts)
    : embedBatchLocal(texts);
}

export async function embedOne(text) {
  const { embeddings, usage } = await embedBatch([text]);
  return { embedding: embeddings[0], usage };
}
