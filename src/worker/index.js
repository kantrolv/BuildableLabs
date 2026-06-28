import { Worker } from 'bullmq';
import { unlink } from 'node:fs/promises';
import { DOC_QUEUE, connection } from '../lib/queue.js';
import { adminClient } from '../lib/supabase.js';
import { extractText } from '../lib/extract.js';
import { chunkText } from '../lib/chunk.js';
import { embedBatch } from '../lib/embeddings.js';
import { reportConfig } from '../config/env.js';

reportConfig();

// The worker has NO user JWT, so it uses the service-role client (RLS bypassed).
// It explicitly sets owner_id from the document row, so ownership/isolation is
// preserved even though RLS isn't enforcing it here.
const db = adminClient();

// OpenAI embeddings accept many inputs per request; batch to stay well under
// request/token limits while minimising round-trips.
const EMBED_BATCH = 64;

async function processDocument(job) {
  const { documentId, ownerId, filePath, mimetype, filename } = job.data;

  await db.from('documents').update({ status: 'processing', error: null }).eq('id', documentId);

  // 1) extract → 2) chunk
  const text = await extractText(filePath, mimetype, filename);
  const chunks = chunkText(text);
  if (chunks.length === 0) throw new Error('No extractable text in document');

  // 3) embed (batched) and 4) insert chunks
  let totalTokens = 0;
  let chunkIndex = 0;
  for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
    const batch = chunks.slice(i, i + EMBED_BATCH);
    const { embeddings, usage } = await embedBatch(batch);
    totalTokens += usage.tokens;

    const rows = batch.map((content, j) => ({
      document_id: documentId,
      owner_id: ownerId,
      chunk_index: chunkIndex + j,
      content,
      embedding: embeddings[j],
    }));
    const { error } = await db.from('chunks').insert(rows);
    if (error) throw new Error(`chunk insert failed: ${error.message}`);
    chunkIndex += batch.length;
  }

  // 5) mark ready
  await db.from('documents')
    .update({ status: 'ready', chunk_count: chunkIndex, error: null })
    .eq('id', documentId);

  await unlink(filePath).catch(() => {}); // best-effort cleanup
  console.log(`[worker] ${filename} ready: ${chunkIndex} chunks, ${totalTokens} embed tokens`);
  return { chunks: chunkIndex, tokens: totalTokens };
}

const worker = new Worker(DOC_QUEUE, processDocument, { connection, concurrency: 2 });

// On final failure (after retries), record the error on the document so the
// user/admin can see why it failed.
worker.on('failed', async (job, err) => {
  console.error(`[worker] job ${job?.id} failed:`, err.message);
  if (job?.data?.documentId && job.attemptsMade >= (job.opts.attempts ?? 1)) {
    await adminClient()
      .from('documents')
      .update({ status: 'failed', error: err.message })
      .eq('id', job.data.documentId)
      .then(() => {}, () => {});
  }
});

worker.on('ready', () => console.log('[worker] listening on queue:', DOC_QUEUE));
console.log('[worker] started');
