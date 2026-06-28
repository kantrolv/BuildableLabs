import { Router } from 'express';
import multer from 'multer';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { requireAuth } from '../middleware/auth.js';
import { enqueueDocument } from '../lib/queue.js';

const UPLOAD_DIR = path.resolve('uploads');
mkdirSync(UPLOAD_DIR, { recursive: true });

// Store to local disk; the worker reads the file, then deletes it. (Production
// would use Supabase Storage / S3 so API and worker can scale independently —
// noted as a tradeoff in the README.)
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`),
});
const upload = multer({ storage, limits: { fileSize: 20 * 1024 * 1024 } });

export const documentsRouter = Router();

/**
 * POST /documents (multipart, field "file"): non-blocking upload.
 * Insert a documents row (status pending) via req.db so RLS records the
 * correct owner, enqueue a BullMQ job, return immediately.
 */
documentsRouter.post('/documents', requireAuth, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'file is required (multipart field "file")' });

    const { data, error } = await req.db
      .from('documents')
      .insert({ owner_id: req.user.id, filename: req.file.originalname, status: 'pending' })
      .select('id, status')
      .single();
    if (error) return res.status(400).json({ error: error.message });

    await enqueueDocument({
      documentId: data.id,
      ownerId: req.user.id,
      filePath: req.file.path,
      mimetype: req.file.mimetype,
      filename: req.file.originalname,
    });

    res.status(202).json({ id: data.id, status: data.status });
  } catch (err) {
    next(err);
  }
});

/** GET /documents: list the caller's own documents (RLS-scoped via req.db). */
documentsRouter.get('/documents', requireAuth, async (req, res, next) => {
  try {
    const { data, error } = await req.db
      .from('documents')
      .select('id, filename, status, error, chunk_count, created_at')
      .order('created_at', { ascending: false });
    if (error) return res.status(400).json({ error: error.message });
    res.json({ documents: data });
  } catch (err) {
    next(err);
  }
});
