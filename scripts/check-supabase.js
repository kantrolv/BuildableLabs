import { adminClient } from '../src/lib/supabase.js';

/**
 * Connectivity + schema probe. Run after applying db/schema.sql:
 *   node scripts/check-supabase.js
 * Uses the service-role client so it can see whether each table exists
 * regardless of RLS.
 */
const db = adminClient();
const tables = ['profiles', 'documents', 'chunks', 'query_logs'];

let ok = true;
for (const t of tables) {
  const { error } = await db.from(t).select('*', { count: 'exact', head: true });
  if (error) {
    ok = false;
    // "relation does not exist" => schema not applied yet.
    console.log(`✗ ${t.padEnd(12)} ${error.message}`);
  } else {
    console.log(`✓ ${t.padEnd(12)} reachable`);
  }
}

// Probe the RPC too — confirms match_chunks() exists with the right signature.
const { error: rpcErr } = await db.rpc('match_chunks', {
  query_embedding: Array(1536).fill(0),
  match_count: 1,
});
if (rpcErr) {
  ok = false;
  console.log(`✗ match_chunks()  ${rpcErr.message}`);
} else {
  console.log('✓ match_chunks() callable');
}

console.log(ok ? '\nAll good — schema is applied.' : '\nSome objects missing — apply db/schema.sql in the Supabase SQL editor.');
process.exit(ok ? 0 : 1);
