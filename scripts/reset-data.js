import { adminClient } from '../src/lib/supabase.js';

/**
 * Wipe all documents (cascade-deletes chunks), query_logs, and audit_logs so
 * the shared corpus is clean. Useful before a demo or a meaningful eval run,
 * since under Model B every document is searchable by everyone and leftover
 * test documents pollute retrieval. Does NOT delete users.
 */
const db = adminClient();
const all = '00000000-0000-0000-0000-000000000000'; // sentinel: delete every row

for (const table of ['chunks', 'documents', 'query_logs', 'audit_logs']) {
  const { error } = await db.from(table).delete().neq('id', all);
  console.log(error ? `✗ ${table}: ${error.message}` : `✓ cleared ${table}`);
}
console.log('Corpus reset. Upload fresh documents as an admin.');
