import { adminClient } from '../src/lib/supabase.js';

/**
 * Phase 7 test (Model B): audit logs + retry are the live advanced features.
 * (Per-document sharing still exists as an endpoint but is superseded by the
 * shared-corpus read model, so it is not asserted here.)
 * Requires API + worker running.
 */
const API = process.env.API_URL || 'http://localhost:4000';
const admin = adminClient();
const PW = 'Passw0rd!test';
const ADMIN = 'audit-admin@example.com';
const USER = 'audit-user@example.com';

async function recreate(email, role = 'user') {
  const { data: list } = await admin.auth.admin.listUsers();
  const ex = list.users.find((u) => u.email === email);
  if (ex) await admin.auth.admin.deleteUser(ex.id);
  const { data } = await admin.auth.admin.createUser({ email, password: PW, email_confirm: true });
  if (role === 'admin') await admin.from('profiles').update({ role: 'admin' }).eq('id', data.user.id);
}
async function login(email) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PW }),
  });
  return (await r.json()).access_token;
}

let pass = true;
const check = (l, ok) => { console.log(`${ok ? '✓' : '✗ FAIL'} ${l}`); if (!ok) pass = false; };

await recreate(ADMIN, 'admin');
await recreate(USER);
const tAdmin = await login(ADMIN);
const tUser = await login(USER);

// admin uploads (audit: document.upload), wait ready
const buf = await (await import('node:fs/promises')).readFile(new URL('../evals/sample.txt', import.meta.url));
const form = new FormData();
form.append('file', new Blob([buf], { type: 'text/plain' }), 'audit.txt');
const up = await fetch(`${API}/documents`, { method: 'POST', headers: { Authorization: `Bearer ${tAdmin}` }, body: form });
const docId = (await up.json()).id;
for (let i = 0; i < 25; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const list = await (await fetch(`${API}/documents`, { headers: { Authorization: `Bearer ${tAdmin}` } })).json();
  if (list.documents.find((d) => d.id === docId)?.status === 'ready') break;
}

// user queries (audit: query)
await fetch(`${API}/query`, {
  method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${tUser}` },
  body: JSON.stringify({ question: 'What are the support hours?' }),
});

const audit = await (await fetch(`${API}/admin/audit-logs`, { headers: { Authorization: `Bearer ${tAdmin}` } })).json();
const actions = new Set((audit.logs || []).map((l) => l.action));
check('audit log captured document.upload', actions.has('document.upload'));
check('audit log captured query', actions.has('query'));

// non-admin cannot read audit logs
const forbidden = await fetch(`${API}/admin/audit-logs`, { headers: { Authorization: `Bearer ${tUser}` } });
check('non-admin cannot read audit logs (403)', forbidden.status === 403);

console.log(pass ? '\nPHASE 7 (Model B): ALL CHECKS PASSED' : '\nPHASE 7 (Model B): FAILURES ABOVE');
process.exit(pass ? 0 : 1);
