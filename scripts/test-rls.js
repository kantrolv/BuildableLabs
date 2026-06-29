import { adminClient, userClient } from '../src/lib/supabase.js';

/**
 * RLS / multi-tenant isolation test for MODEL B (shared knowledge base).
 * Requires API + worker running. Proves:
 *  - a normal USER cannot upload (admin-only) -> 403
 *  - all logged-in users CAN read the shared corpus
 *  - query history is per-user: A cannot read B's query_logs (and vice versa)
 *  - the admin (service-role / is_admin) can see everyone's query_logs
 */
const API = process.env.API_URL || 'http://localhost:4000';
const admin = adminClient();
const PW = 'Passw0rd!test';
const A = 'iso-a@example.com';
const B = 'iso-b@example.com';
const ADMIN = 'iso-admin@example.com';

async function recreate(email, role = 'user') {
  const { data: list } = await admin.auth.admin.listUsers();
  const ex = list.users.find((u) => u.email === email);
  if (ex) await admin.auth.admin.deleteUser(ex.id);
  const { data } = await admin.auth.admin.createUser({ email, password: PW, email_confirm: true });
  if (role === 'admin') await admin.from('profiles').update({ role: 'admin' }).eq('id', data.user.id);
  return data.user.id;
}
async function login(email) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PW }),
  });
  return (await r.json()).access_token;
}
async function ask(token, question) {
  const r = await fetch(`${API}/query`, {
    method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ question }),
  });
  return { status: r.status, body: await r.json() };
}

let pass = true;
const check = (l, ok) => { console.log(`${ok ? '✓' : '✗ FAIL'} ${l}`); if (!ok) pass = false; };

await recreate(ADMIN, 'admin');
const aId = await recreate(A);
const bId = await recreate(B);
const tAdmin = await login(ADMIN);
const tA = await login(A);
const tB = await login(B);

// Admin seeds one document so the corpus is non-empty.
const buf = await (await import('node:fs/promises')).readFile(new URL('../evals/sample.txt', import.meta.url));
const form = new FormData();
form.append('file', new Blob([buf], { type: 'text/plain' }), 'corpus.txt');
const up = await fetch(`${API}/documents`, { method: 'POST', headers: { Authorization: `Bearer ${tAdmin}` }, body: form });
const docId = (await up.json()).id;
for (let i = 0; i < 25; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const list = await (await fetch(`${API}/documents`, { headers: { Authorization: `Bearer ${tAdmin}` } })).json();
  if (list.documents.find((d) => d.id === docId)?.status === 'ready') break;
}

// 1) A normal user cannot upload (admin-only)
const f2 = new FormData();
f2.append('file', new Blob(['nope'], { type: 'text/plain' }), 'x.txt');
const userUpload = await fetch(`${API}/documents`, { method: 'POST', headers: { Authorization: `Bearer ${tA}` }, body: f2 });
check('user upload is rejected (403)', userUpload.status === 403);

// 2) All logged-in users can read the shared corpus
const listA = await (await fetch(`${API}/documents`, { headers: { Authorization: `Bearer ${tA}` } })).json();
check('user A can read the shared corpus (>=1 doc)', (listA.documents?.length ?? 0) >= 1);

// Generate query history for A and B
await ask(tA, 'How many vacation days do employees get?');
await ask(tB, 'What are the support hours?');

// 3) Query-history isolation via each user's RLS-scoped client
const dbA = userClient(tA);
const { data: aLogs } = await dbA.from('query_logs').select('user_id');
check('A sees only its own query_logs', aLogs.length > 0 && aLogs.every((r) => r.user_id === aId));
const dbB = userClient(tB);
const { data: bLogs } = await dbB.from('query_logs').select('user_id');
check('B sees only its own query_logs', bLogs.length > 0 && bLogs.every((r) => r.user_id === bId));
check('A cannot see B\'s query_logs', !aLogs.some((r) => r.user_id === bId));

// 4) Admin (is_admin) can see everyone's query_logs
const dbAdmin = userClient(tAdmin);
const { data: allLogs } = await dbAdmin.from('query_logs').select('user_id');
check('admin can see both A and B query_logs', allLogs.some((r) => r.user_id === aId) && allLogs.some((r) => r.user_id === bId));

console.log(pass ? '\nMODEL B ISOLATION: ALL CHECKS PASSED' : '\nMODEL B ISOLATION: FAILURES ABOVE');
process.exit(pass ? 0 : 1);
