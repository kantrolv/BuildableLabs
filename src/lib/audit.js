import { adminClient } from './supabase.js';

/**
 * Write an audit entry. Uses the service-role client so logging never fails
 * due to RLS and is independent of the caller's permissions. Best-effort:
 * an audit write must never break the user's actual request, so we swallow
 * errors (and log them) rather than throw.
 */
export async function logAudit(userId, action, { targetType = null, targetId = null, metadata = null } = {}) {
  try {
    await adminClient().from('audit_logs').insert({
      user_id: userId,
      action,
      target_type: targetType,
      target_id: targetId != null ? String(targetId) : null,
      metadata,
    });
  } catch (err) {
    console.error('[audit] failed to write:', err.message);
  }
}
