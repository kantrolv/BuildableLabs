/**
 * Phase 6 manual test. Requires API running and users seeded (test-auth.js).
 * Checks admin metrics/low-confidence/thresholds and that non-admins get 403.
 */
const API = process.env.API_URL || 'http://localhost:4000';
const PW = 'Passw0rd!test';

async function login(email) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PW }),
  });
  return (await r.json()).access_token;
}

const adminToken = await login('admin@example.com');
const userToken = await login('alice@example.com');

const get = (path, token) => fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });

console.log('=== GET /admin/metrics (admin) ===');
let r = await get('/admin/metrics', adminToken);
console.log(r.status, JSON.stringify(await r.json(), null, 2));

console.log('\n=== GET /admin/low-confidence (admin) ===');
r = await get('/admin/low-confidence', adminToken);
const lc = await r.json();
console.log(r.status, `${lc.answers?.length ?? 0} flagged answers`);
if (lc.answers?.[0]) console.log('  e.g.', JSON.stringify({ q: lc.answers[0].question, confidence: lc.answers[0].confidence, groundedness: lc.answers[0].groundedness }));

console.log('\n=== PUT /admin/thresholds (admin) ===');
r = await fetch(`${API}/admin/thresholds`, {
  method: 'PUT',
  headers: { 'content-type': 'application/json', Authorization: `Bearer ${adminToken}` },
  body: JSON.stringify({ retrievalThreshold: 0.4 }),
});
console.log(r.status, JSON.stringify(await r.json()));

console.log('\n=== GET /admin/metrics (non-admin alice) -> expect 403 ===');
r = await get('/admin/metrics', userToken);
console.log(r.status, JSON.stringify(await r.json()));

console.log('\nPhase 6 admin check done.');
