import { userClient } from '../lib/supabase.js';

/**
 * requireAuth: verifies the Bearer JWT, loads the caller's role, and attaches
 *   - req.user  : the authenticated Supabase user
 *   - req.role  : 'user' | 'admin' (from the profiles table)
 *   - req.db    : an RLS-scoped Supabase client bound to THIS user's JWT.
 *                 Every query through req.db is governed by RLS, so handlers
 *                 can't accidentally read another user's rows.
 *
 * We validate the token by asking Supabase Auth who it belongs to
 * (auth.getUser) rather than verifying the signature ourselves — that way a
 * revoked/expired token is rejected by the auth server.
 */
export async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing Bearer token' });

    const db = userClient(token);
    const { data: { user }, error } = await db.auth.getUser();
    if (error || !user) return res.status(401).json({ error: 'Invalid or expired token' });

    // Role lives in profiles; RLS lets a user read their own profile row.
    const { data: profile } = await db
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();

    req.user = user;
    req.role = profile?.role ?? 'user';
    req.db = db;
    next();
  } catch (err) {
    next(err);
  }
}

/** requireAdmin: use AFTER requireAuth. Rejects non-admins with 403. */
export function requireAdmin(req, res, next) {
  if (req.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  next();
}
