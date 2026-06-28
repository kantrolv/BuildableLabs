import 'dotenv/config';

/**
 * Centralised, validated config. Imported by both the API and the worker.
 *
 * Design choice: we FAIL FAST on malformed numeric settings (a typo'd
 * threshold is a real bug), but only WARN on missing service credentials.
 * That lets the scaffold boot and /health respond before Supabase/Groq keys
 * exist, while still telling the operator what is unconfigured. Each client
 * (Supabase/OpenAI/Groq) hard-requires its own keys lazily when first used.
 */

function num(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (Number.isNaN(parsed)) {
    throw new Error(`Env var ${name} must be a number, got "${raw}"`);
  }
  return parsed;
}

export const config = {
  port: num('PORT', 4000),

  supabase: {
    url: process.env.SUPABASE_URL,
    anonKey: process.env.SUPABASE_ANON_KEY,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  },

  // 'local' (Transformers.js, free) | 'openai' (text-embedding-3-small).
  // Defaults to local because the OpenAI account had no quota; both yield
  // 1536-dim vectors so the schema is unchanged. See README.
  embeddingProvider: process.env.EMBEDDING_PROVIDER || 'local',

  openai: {
    apiKey: process.env.OPENAI_API_KEY,
    embeddingModel: process.env.EMBEDDING_MODEL || 'text-embedding-3-small',
  },

  groq: {
    apiKey: process.env.GROQ_API_KEY,
    model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
  },

  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',

  // Confidence + rate-limit knobs (admin can override thresholds at runtime).
  retrievalThreshold: num('RETRIEVAL_THRESHOLD', 0.35),
  groundednessThreshold: num('GROUNDEDNESS_THRESHOLD', 0.5),
  dailyQueryLimit: num('DAILY_QUERY_LIMIT', 10),
};

/** Warn (don't crash) about anything not yet wired up. Called at boot. */
export function reportConfig() {
  const groups = {
    Supabase: [config.supabase.url, config.supabase.anonKey, config.supabase.serviceRoleKey],
    OpenAI: [config.openai.apiKey],
    Groq: [config.groq.apiKey],
  };
  for (const [name, vals] of Object.entries(groups)) {
    if (vals.some((v) => !v)) {
      console.warn(`[config] ${name} not fully configured — related routes will fail until set.`);
    }
  }
}

/** Hard requirement helper for client modules in later phases. */
export function requireEnv(value, name) {
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}
