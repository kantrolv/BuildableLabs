import { config } from '../config/env.js';

/**
 * Per-user daily rate limit. We count today's rows in query_logs for the user
 * (the same table that powers metrics — no separate counter to drift). Using
 * the RLS-scoped client means the count is naturally limited to this user.
 *
 * Returns { used, remaining, allowed, limit }. "Today" = since UTC midnight.
 */
export async function checkRateLimit(db, limit = config.dailyQueryLimit) {
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);

  const { count, error } = await db
    .from('query_logs')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', startOfDay.toISOString());
  if (error) throw new Error(`rate limit check failed: ${error.message}`);

  const used = count ?? 0;
  return {
    used,
    remaining: Math.max(0, limit - used),
    allowed: used < limit,
    limit,
  };
}
