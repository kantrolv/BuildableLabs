import { readFile } from 'node:fs/promises';

/**
 * Phase 4 / Model B manual test. Requires API + worker running.
 * Run scripts/test-auth.js first (seeds admin@example.com + alice@example.com).
 *
 * Model B: admin uploads to the shared corpus; a normal USER queries it.
 */
const API = process.env.API_URL || 'http://localhost:4000';
const PW = 'Passw0rd!test';

async function login(email) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PW }),
  });
  const b = await r.json();
  if (!r.ok) throw new Error(JSON.stringify(b));
  return b.access_token;
}

async function uploadSampleAsAdmin() {
  const token = await login('admin@example.com');
  const buf = await readFile(new URL('../evals/sample.txt', import.meta.url));
  const form = new FormData();
  form.append('file', new Blob([buf], { type: 'text/plain' }), 'sample.txt');
  const r = await fetch(`${API}/documents`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const id = (await r.json()).id;
  for (let i = 0; i < 25; i++) {
    await new Promise((res) => setTimeout(res, 1000));
    const list = await (await fetch(`${API}/documents`, { headers: { Authorization: `Bearer ${token}` } })).json();
    if (list.documents.find((d) => d.id === id)?.status === 'ready') return;
  }
  throw new Error('sample processing timed out');
}

async function ask(token, question) {
  const r = await fetch(`${API}/query`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ question }),
  });
  return { status: r.status, body: await r.json() };
}

console.log('admin uploading sample to shared corpus...');
await uploadSampleAsAdmin();

// A normal user queries the shared corpus.
const userToken = await login('alice@example.com');

console.log('\n--- IN-DOCUMENT question (asked by a USER) ---');
let r = await ask(userToken, 'How many vacation days do full-time employees get?');
console.log('status', r.status);
console.log('answer:', r.body.answer);
console.log('confidence:', r.body.confidence, 'low_confidence:', r.body.low_confidence);
console.log('retrieval_score:', r.body.retrieval_score, 'groundedness:', r.body.groundedness);
console.log('queries_remaining:', r.body.queries_remaining);

console.log('\n--- OUT-OF-DOCUMENT question ---');
r = await ask(userToken, 'What is the capital of France and who won the 2018 World Cup?');
console.log('status', r.status);
console.log('answer:', r.body.answer);
console.log('confidence:', r.body.confidence, 'low_confidence:', r.body.low_confidence);
console.log('queries_remaining:', r.body.queries_remaining);

console.log('\nPhase 4 / Model B check done.');
