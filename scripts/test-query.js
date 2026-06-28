/**
 * Phase 4 manual test. Requires API + worker running, and alice seeded with
 * sample.txt already uploaded (run test-auth.js + test-upload.js first).
 */
const API = process.env.API_URL || 'http://localhost:4000';
const PW = 'Passw0rd!test';

async function login(email, password) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const b = await r.json();
  if (!r.ok) throw new Error(JSON.stringify(b));
  return b.access_token;
}

async function ask(token, question) {
  const r = await fetch(`${API}/query`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ question }),
  });
  return { status: r.status, body: await r.json() };
}

const token = await login('alice@example.com', PW);

console.log('\n--- IN-DOCUMENT question ---');
let r = await ask(token, 'How many vacation days do full-time employees get?');
console.log('status', r.status);
console.log('answer:', r.body.answer);
console.log('confidence:', r.body.confidence, 'low_confidence:', r.body.low_confidence);
console.log('retrieval_score:', r.body.retrieval_score, 'groundedness:', r.body.groundedness);
console.log('queries_remaining:', r.body.queries_remaining);

console.log('\n--- OUT-OF-DOCUMENT question ---');
r = await ask(token, 'What is the capital of France and who won the 2018 World Cup?');
console.log('status', r.status);
console.log('answer:', r.body.answer);
console.log('confidence:', r.body.confidence, 'low_confidence:', r.body.low_confidence);
console.log('retrieval_score:', r.body.retrieval_score, 'groundedness:', r.body.groundedness);
console.log('queries_remaining:', r.body.queries_remaining);

console.log('\nPhase 4 check done.');
