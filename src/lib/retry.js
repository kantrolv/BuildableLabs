/**
 * Retry a function with exponential backoff. Used to harden external calls
 * (Groq, OpenAI) against transient failures: HTTP 429 (rate limit), 5xx, and
 * network errors. Permanent errors (4xx other than 429) are NOT retried —
 * retrying a 400/401 just wastes time and money.
 */
function isTransient(err) {
  const status = err?.status ?? err?.response?.status;
  if (status === 429) return true;
  if (status && status >= 500) return true;
  if (status && status >= 400) return false; // other 4xx => permanent
  return true; // no status => network/timeout => transient
}

export async function withRetry(fn, { retries = 3, baseDelay = 500, label = 'call' } = {}) {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      attempt++;
      if (attempt > retries || !isTransient(err)) throw err;
      const delay = baseDelay * 2 ** (attempt - 1); // 500, 1000, 2000...
      console.warn(`[retry] ${label} failed (attempt ${attempt}/${retries}): ${err.message}; retrying in ${delay}ms`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}
