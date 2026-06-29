import { readFile, writeFile } from 'node:fs/promises';
import { adminClient } from '../src/lib/supabase.js';
import { chatComplete } from '../src/lib/groq.js';

/**
 * Accuracy eval harness (Phase 6).
 * Runs each evals/questions.json item through POST /query as a seeded user,
 * then uses an LLM-as-judge Groq call to mark the answer correct/incorrect
 * against the expected answer. Writes evals/results.json (read by
 * GET /admin/metrics) and prints the pass rate.
 *
 * Prereqs: API + worker running; the eval user must have evals/sample.txt
 * uploaded and ready. This script seeds that automatically.
 */
const API = process.env.API_URL || 'http://localhost:4000';
const EVAL_EMAIL = 'eval@example.com';
const PW = 'Passw0rd!test';

const admin = adminClient();

async function seedEvalUser() {
  const { data: list } = await admin.auth.admin.listUsers();
  const existing = list.users.find((u) => u.email === EVAL_EMAIL);
  if (existing) await admin.auth.admin.deleteUser(existing.id);
  const { data } = await admin.auth.admin.createUser({ email: EVAL_EMAIL, password: PW, email_confirm: true });
  // Model B: only admins can upload, so the eval user (which uploads the
  // sample corpus) is promoted to admin.
  await admin.from('profiles').update({ role: 'admin' }).eq('id', data.user.id);
}

async function login() {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: EVAL_EMAIL, password: PW }),
  });
  return (await r.json()).access_token;
}

async function uploadSample(token) {
  const buf = await readFile(new URL('./sample.txt', import.meta.url));
  const form = new FormData();
  form.append('file', new Blob([buf], { type: 'text/plain' }), 'sample.txt');
  const r = await fetch(`${API}/documents`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form,
  });
  const id = (await r.json()).id;
  for (let i = 0; i < 25; i++) {
    await new Promise((res) => setTimeout(res, 1000));
    const list = await (await fetch(`${API}/documents`, { headers: { Authorization: `Bearer ${token}` } })).json();
    const doc = list.documents.find((d) => d.id === id);
    if (doc?.status === 'ready') return;
    if (doc?.status === 'failed') throw new Error('sample failed to process: ' + doc.error);
  }
  throw new Error('sample processing timed out');
}

async function ask(token, question) {
  const r = await fetch(`${API}/query`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ question }),
  });
  return (await r.json()).answer;
}

// LLM-as-judge: returns true/false for whether the answer matches expected.
async function judge(question, expected, answer) {
  const { content } = await chatComplete(
    [
      { role: 'system', content: 'You grade answers. Reply with exactly "CORRECT" or "INCORRECT". An answer is CORRECT if it conveys the same key facts as the expected answer, even if worded differently.' },
      { role: 'user', content: `Question: ${question}\nExpected: ${expected}\nAnswer: ${answer}\nVerdict:` },
    ],
    { temperature: 0, maxTokens: 4 },
  );
  return /correct/i.test(content) && !/incorrect/i.test(content);
}

const questions = JSON.parse(await readFile(new URL('./questions.json', import.meta.url), 'utf8'));

await seedEvalUser();
const token = await login();
console.log('uploading + processing sample.txt...');
await uploadSample(token);

let passed = 0;
const details = [];
for (const { question, expected } of questions) {
  const answer = await ask(token, question);
  const ok = await judge(question, expected, answer);
  if (ok) passed++;
  details.push({ question, expected, answer, correct: ok });
  console.log(`${ok ? '✓' : '✗'} ${question}\n    -> ${answer}`);
}

const result = {
  total: questions.length,
  passed,
  passRate: Number((passed / questions.length).toFixed(2)),
  ranAt: new Date().toISOString(),
  details,
};
await writeFile(new URL('./results.json', import.meta.url), JSON.stringify(result, null, 2));
console.log(`\nPass rate: ${passed}/${questions.length} (${(result.passRate * 100).toFixed(0)}%)`);
console.log('Wrote evals/results.json (surfaced in GET /admin/metrics).');
