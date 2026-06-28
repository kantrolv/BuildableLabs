import { adminClient } from '../src/lib/supabase.js';

/**
 * Phase 7 test: document sharing (RLS) + audit logs.
 * Requires API + worker running AND db/phase7.sql applied.
 */
const API = process.env.API_URL || 'http://localhost:4000';
const admin = adminClient();
const PW = 'Passw0rd!test';
const A = 'share-a@example.com';
const B = 'share-b@example.com';
const SECRET = 'The Orion launch date is March 14th, 2027.';

async function recreate(email) {
  const { data: list } = await admin.auth.admin.listUsers();
  const ex = list.users.find((u) => u.email === email);
  if (ex) await admin.auth.admin.deleteUser(ex.id);
  await admin.auth.admin.createUser({ email, password: PW, email_confirm: true });
}
async function login(email) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PW }),
  });
  return (await r.json()).access_token;
}
async function upload(token, text) {
  const form = new FormData();
  form.append('file', new Blob([text], { type: 'text/plain' }), 'orion.txt');
  const r = await fetch(`${API}/documents`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const id = (await r.json()).id;
  for (let i = 0; i < 25; i++) {
    await new Promise((res) => setTimeout(res, 1000));
    const list = await (await fetch(`${API}/documents`, { headers: { Authorization: `Bearer ${token}` } })).json();
    if (list.documents.find((d) => d.id === id)?.status === 'ready') return id;
  }
  throw new Error('processing timed out');
}
async function ask(token, q) {
  const r = await fetch(`${API}/query`, {
    method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ question: q }),
  });
  return await r.json();
}

let pass = true;
const check = (l, ok) => { console.log(`${ok ? '✓' : '✗ FAIL'} ${l}`); if (!ok) pass = false; };

await recreate(A); await recreate(B);
const tA = await login(A); const tB = await login(B);
const docId = await upload(tA, SECRET);

// Before sharing: B cannot retrieve A's secret
let q = await ask(tB, 'What is the Orion launch date?');
check('before share: B cannot see A\'s content', !JSON.stringify(q.sources || []).includes('Orion'));

// A shares with B
const shareRes = await fetch(`${API}/documents/${docId}/share`, {
  method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${tA}` },
  body: JSON.stringify({ email: B }),
});
check('A shares document with B (200)', shareRes.status === 200);

// After sharing: B sees the shared doc and can query it
const listB = await (await fetch(`${API}/documents`, { headers: { Authorization: `Bearer ${tB}` } })).json();
check('after share: B\'s document list includes shared doc', listB.documents.some((d) => d.id === docId));
q = await ask(tB, 'What is the Orion launch date?');
check('after share: B can now retrieve the shared content', JSON.stringify(q.sources || []).includes('Orion'));
console.log(`   (B's answer: "${q.answer}")`);

// Audit logs (admin)
const adminTok = await login('admin@example.com');
const audit = await (await fetch(`${API}/admin/audit-logs`, { headers: { Authorization: `Bearer ${adminTok}` } })).json();
const actions = new Set((audit.logs || []).map((l) => l.action));
check('audit log captured document.upload', actions.has('document.upload'));
check('audit log captured document.share', actions.has('document.share'));
check('audit log captured query', actions.has('query'));

console.log(pass ? '\nPHASE 7: ALL CHECKS PASSED' : '\nPHASE 7: FAILURES ABOVE');
process.exit(pass ? 0 : 1);
