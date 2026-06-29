import { readFile } from 'node:fs/promises';

/**
 * Phase 3 manual test. Requires API + worker + Redis running.
 * Model B: uploads are admin-only, so we use the seeded admin account.
 * Run scripts/test-auth.js first to seed admin@example.com.
 */
const API = process.env.API_URL || 'http://localhost:4000';
const PW = 'Passw0rd!test';
const UPLOADER = 'admin@example.com';

async function login(email, password) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const b = await r.json();
  if (!r.ok) throw new Error(`login failed: ${JSON.stringify(b)}`);
  return b.access_token;
}

const token = await login(UPLOADER, PW);

// Upload sample.txt as multipart
const buf = await readFile(new URL('../evals/sample.txt', import.meta.url));
const form = new FormData();
form.append('file', new Blob([buf], { type: 'text/plain' }), 'sample.txt');

let r = await fetch(`${API}/documents`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: form,
});
const uploaded = await r.json();
console.log('POST /documents ->', r.status, uploaded); // expect 202 pending, instant
const docId = uploaded.id;

// Poll GET /documents until the worker flips status to ready/failed
for (let i = 0; i < 20; i++) {
  await new Promise((res) => setTimeout(res, 1000));
  r = await fetch(`${API}/documents`, { headers: { Authorization: `Bearer ${token}` } });
  const { documents } = await r.json();
  const doc = documents.find((d) => d.id === docId);
  console.log(`  [t+${i + 1}s] status=${doc.status} chunks=${doc.chunk_count}${doc.error ? ' error=' + doc.error : ''}`);
  if (doc.status === 'ready' || doc.status === 'failed') break;
}
console.log('\nPhase 3 check done.');
