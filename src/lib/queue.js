import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { config } from '../config/env.js';

export const DOC_QUEUE = 'document-processing';

// BullMQ requires maxRetriesPerRequest: null on the connection.
export const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
// Avoid unhandled 'error' noise/crashes when Redis is briefly unavailable;
// ioredis reconnects on its own.
connection.on('error', (err) => console.error('[redis]', err.message));

/** Producer-side queue handle (used by the API to enqueue jobs). */
export const docQueue = new Queue(DOC_QUEUE, { connection });

/**
 * Enqueue a document for processing. Retries with exponential backoff so a
 * transient OpenAI/DB blip doesn't permanently fail an upload.
 */
export function enqueueDocument(payload) {
  return docQueue.add('process', payload, {
    attempts: 3,
    backoff: { type: 'exponential', delay: 2000 },
    removeOnComplete: 100,
    removeOnFail: 500,
  });
}
