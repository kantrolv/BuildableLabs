import { Router } from 'express';
import { readFile } from 'node:fs/promises';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { adminClient } from '../lib/supabase.js';
import { getThresholds, setThresholds } from '../lib/settings.js';
import { logAudit } from '../lib/audit.js';

export const adminRouter = Router();

// All admin routes: authenticated AND admin role. Metrics use the service-role
// client (RLS bypassed) deliberately — admins aggregate across ALL users.
adminRouter.use('/admin', requireAuth, requireAdmin);

/** Latest eval pass rate, if evals/run.js has been run. */
async function readEvalAccuracy() {
  try {
    const raw = await readFile(new URL('../../evals/results.json', import.meta.url), 'utf8');
    const r = JSON.parse(raw);
    return { pass_rate: r.passRate, passed: r.passed, total: r.total, ran_at: r.ranAt };
  } catch {
    return null; // eval not run yet
  }
}

adminRouter.get('/admin/metrics', async (_req, res, next) => {
  try {
    const db = adminClient();

    // Aggregate query_logs in JS (fine at take-home scale; a SQL RPC would
    // scale better). Pull only the columns we need.
    const { data: logs, error: logErr } = await db
      .from('query_logs')
      .select('prompt_tokens, completion_tokens, cost, low_confidence');
    if (logErr) throw new Error(logErr.message);

    const totalQueries = logs.length;
    const totalTokens = logs.reduce((s, r) => s + r.prompt_tokens + r.completion_tokens, 0);
    const totalCost = logs.reduce((s, r) => s + Number(r.cost), 0);
    const lowConfidenceCount = logs.filter((r) => r.low_confidence).length;

    const { count: documentCount, error: docErr } = await db
      .from('documents')
      .select('id', { count: 'exact', head: true });
    if (docErr) throw new Error(docErr.message);

    res.json({
      total_queries: totalQueries,
      total_tokens: totalTokens,
      total_cost: Number(totalCost.toFixed(6)),
      document_count: documentCount ?? 0,
      low_confidence_count: lowConfidenceCount,
      accuracy: await readEvalAccuracy(),
      thresholds: getThresholds(),
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/admin/low-confidence', async (_req, res, next) => {
  try {
    const { data, error } = await adminClient()
      .from('query_logs')
      .select('id, user_id, question, answer, confidence, retrieval_score, groundedness, created_at')
      .eq('low_confidence', true)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    res.json({ answers: data });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/admin/thresholds', async (req, res) => {
  const { retrievalThreshold, groundednessThreshold } = req.body || {};
  const updated = setThresholds({ retrievalThreshold, groundednessThreshold });
  await logAudit(req.user.id, 'threshold.update', { targetType: 'settings', metadata: updated });
  res.json({ thresholds: updated });
});

adminRouter.get('/admin/audit-logs', async (_req, res, next) => {
  try {
    const { data, error } = await adminClient()
      .from('audit_logs')
      .select('id, user_id, action, target_type, target_id, metadata, created_at')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    res.json({ logs: data });
  } catch (err) {
    next(err);
  }
});
