import OpenAI from 'openai';
import { config, requireEnv } from '../config/env.js';
import { computeCost } from './pricing.js';
import { withRetry } from './retry.js';

// Groq exposes an OpenAI-compatible API, so we reuse the OpenAI SDK with a
// custom baseURL rather than add another dependency.
let _client = null;
function client() {
  if (_client) return _client;
  _client = new OpenAI({
    apiKey: requireEnv(config.groq.apiKey, 'GROQ_API_KEY'),
    baseURL: 'https://api.groq.com/openai/v1',
  });
  return _client;
}

/**
 * Chat completion. Returns { content, usage:{promptTokens, completionTokens,
 * cost} }. Low temperature by default for grounded, deterministic answers.
 */
export async function chatComplete(messages, { temperature = 0.1, maxTokens = 1024 } = {}) {
  const model = config.groq.model;
  const res = await withRetry(
    () => client().chat.completions.create({ model, messages, temperature, max_tokens: maxTokens }),
    { label: 'groq.chat' },
  );
  const promptTokens = res.usage?.prompt_tokens ?? 0;
  const completionTokens = res.usage?.completion_tokens ?? 0;
  return {
    content: res.choices[0]?.message?.content ?? '',
    usage: {
      promptTokens,
      completionTokens,
      cost: computeCost(model, promptTokens, completionTokens),
    },
  };
}
