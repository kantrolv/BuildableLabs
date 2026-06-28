import { createClient } from '@supabase/supabase-js';
import { config, requireEnv } from '../config/env.js';

/**
 * TWO clients, used deliberately — this is the heart of the isolation model.
 *
 * 1) userClient(jwt): anon key + the request's user JWT in the Authorization
 *    header. RLS IS ENFORCED — auth.uid() resolves to the logged-in user, so
 *    every query (including match_chunks similarity search) only ever touches
 *    that user's rows. Use for all normal per-user requests.
 *
 * 2) adminClient(): service-role key. RLS IS BYPASSED. Use ONLY in background
 *    workers (which act on behalf of a user but have no JWT) and admin-wide
 *    metrics. The service-role key must NEVER reach the frontend.
 */

/** RLS-scoped client for a single request, keyed by the caller's JWT. */
export function userClient(jwt) {
  const url = requireEnv(config.supabase.url, 'SUPABASE_URL');
  const anon = requireEnv(config.supabase.anonKey, 'SUPABASE_ANON_KEY');
  return createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

let _anon = null;
/** Singleton anon client with NO JWT — used only for signup/login. */
export function anonClient() {
  if (_anon) return _anon;
  const url = requireEnv(config.supabase.url, 'SUPABASE_URL');
  const anon = requireEnv(config.supabase.anonKey, 'SUPABASE_ANON_KEY');
  _anon = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _anon;
}

let _admin = null;
/** Singleton service-role client. RLS bypassed — handle with care. */
export function adminClient() {
  if (_admin) return _admin;
  const url = requireEnv(config.supabase.url, 'SUPABASE_URL');
  const key = requireEnv(config.supabase.serviceRoleKey, 'SUPABASE_SERVICE_ROLE_KEY');
  _admin = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _admin;
}
