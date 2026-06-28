import { adminClient } from '../src/lib/supabase.js';

/**
 * Phase 2 manual test. Requires the API running (npm run dev).
 * Creates two confirmed users (one promoted to admin), then checks:
 *   - GET /me with a valid token returns {id,email,role}
 *   - GET /me with no token returns 401
 */
const API = process.env.API_URL || 'http://localhost:4000';
const admin = adminClient();

async function ensureUser(email, password, role) {
  // Idempotent: delete any prior run's user with this email, then recreate.
  const { data: list } = await admin.auth.admin.listUsers();
  const existing = list.users.find((u) => u.email === email);
  if (existing) await admin.auth.admin.deleteUser(existing.id);

  const { data, error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
  });
  if (error) throw error;
  const id = data.user.id;

  if (role === 'admin') {
    // Promote via service role (bypasses RLS). Trigger already made the row.
    const { error: upErr } = await admin.from('profiles').update({ role: 'admin' }).eq('id', id);
    if (upErr) throw upErr;
  }
  return id;
}

async function login(email, password) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await r.json();
  if (!r.ok) throw new Error(`login failed: ${JSON.stringify(body)}`);
  return body.access_token;
}

const PW = 'Passw0rd!test';
const userId = await ensureUser('alice@example.com', PW, 'user');
const adminId = await ensureUser('admin@example.com', PW, 'admin');
console.log('seeded users:', { userId, adminId });

const userToken = await login('alice@example.com', PW);
const adminToken = await login('admin@example.com', PW);

// /me with valid user token
let r = await fetch(`${API}/me`, { headers: { Authorization: `Bearer ${userToken}` } });
console.log('GET /me (user) ->', r.status, await r.json());

// /me with valid admin token
r = await fetch(`${API}/me`, { headers: { Authorization: `Bearer ${adminToken}` } });
console.log('GET /me (admin) ->', r.status, await r.json());

// /me with no token -> 401
r = await fetch(`${API}/me`);
console.log('GET /me (no token) ->', r.status, await r.json());

console.log('\nPhase 2 check done.');
