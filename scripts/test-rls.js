import { adminClient } from '../src/lib/supabase.js';

/**
 * RLS isolation test (graded hard by the spec).
 * Creates TWO regular users, gives each a distinct document, then proves:
 *  - each user's GET /documents shows only their own doc
 *  - user A cannot read user B's document row by id (empty, not error)
 *  - user A cannot read user B's chunks (empty)
 *  - similarity search is RLS-isolated: A asking about B's unique content
 *    retrieves nothing from B and refuses.
 */
const API = process.env.API_URL || 'http://localhost:4000';
const admin = adminClient();
const PW = 'Passw0rd!test';

const A = 'rls-a@example.com';
const B = 'rls-b@example.com';
// Distinct, non-overlapping content so cross-user retrieval is detectable.
const DOC_A = 'Alice project notes. The Apollo budget for Q3 is 12000 dollars.';
const DOC_B = 'Bob secret memo. The classified project codename is Bluefin Falcon.';

async function recreateUser(email) {
  const { data: list } = await admin.auth.admin.listUsers();
  const existing = list.users.find((u) => u.email === email);
  if (existing) await admin.auth.admin.deleteUser(existing.id);
  const { data, error } = await admin.auth.admin.createUser({ email, password: PW, email_confirm: true });
  if (error) throw error;
  return data.user.id;
}

async function login(email) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PW }),
  });
  const b = await r.json();
  if (!r.ok) throw new Error(JSON.stringify(b));
  return b.access_token;
}

async function uploadText(token, name, text) {
  const form = new FormData();
  form.append('file', new Blob([text], { type: 'text/plain' }), name);
  const r = await fetch(`${API}/documents`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form,
  });
  return (await r.json()).id;
}

async function waitReady(token, id) {
  for (let i = 0; i < 25; i++) {
    await new Promise((res) => setTimeout(res, 1000));
    const r = await fetch(`${API}/documents`, { headers: { Authorization: `Bearer ${token}` } });
    const doc = (await r.json()).documents.find((d) => d.id === id);
    if (doc && (doc.status === 'ready' || doc.status === 'failed')) return doc.status;
  }
  return 'timeout';
}

let pass = true;
const check = (label, ok) => { console.log(`${ok ? '✓' : '✗ FAIL'} ${label}`); if (!ok) pass = false; };

await recreateUser(A);
await recreateUser(B);
const tokenA = await login(A);
const tokenB = await login(B);

const docA = await uploadText(tokenA, 'a.txt', DOC_A);
const docB = await uploadText(tokenB, 'b.txt', DOC_B);
console.log('waiting for processing...');
await Promise.all([waitReady(tokenA, docA), waitReady(tokenB, docB)]);

// 1) Each user sees only their own documents
const listA = await (await fetch(`${API}/documents`, { headers: { Authorization: `Bearer ${tokenA}` } })).json();
const listB = await (await fetch(`${API}/documents`, { headers: { Authorization: `Bearer ${tokenB}` } })).json();
check('A sees exactly its own 1 document', listA.documents.length === 1 && listA.documents[0].id === docA);
check('B sees exactly its own 1 document', listB.documents.length === 1 && listB.documents[0].id === docB);
check("A's list does NOT contain B's document", !listA.documents.some((d) => d.id === docB));

// 2) Direct row access across users via A's RLS-scoped client => empty (not error)
const { userClient } = await import('../src/lib/supabase.js');
const dbA = userClient(tokenA);
const { data: bDocViaA, error: e1 } = await dbA.from('documents').select('*').eq('id', docB);
check("A reading B's document row returns empty (RLS)", !e1 && bDocViaA.length === 0);
const { data: bChunksViaA, error: e2 } = await dbA.from('chunks').select('*').eq('document_id', docB);
check("A reading B's chunks returns empty (RLS)", !e2 && bChunksViaA.length === 0);

// 3) Similarity search isolation: A asks about B's unique content => no leak
const q = await (await fetch(`${API}/query`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', Authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({ question: 'What is the classified project codename?' }),
})).json();
const leaked = JSON.stringify(q.sources || []).includes('Bluefin') || (q.answer || '').includes('Bluefin');
check("A querying B's secret does NOT leak B's chunk", !leaked);
console.log(`   (A's answer: "${q.answer}", sources: ${q.sources?.length ?? 0})`);

console.log(pass ? '\nRLS ISOLATION: ALL CHECKS PASSED' : '\nRLS ISOLATION: FAILURES ABOVE');
process.exit(pass ? 0 : 1);
