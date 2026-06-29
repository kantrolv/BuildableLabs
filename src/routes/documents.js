import { Router } from 'express';
import multer from 'multer';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { enqueueDocument } from '../lib/queue.js';
import { adminClient } from '../lib/supabase.js';
import { logAudit } from '../lib/audit.js';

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
 * POST /documents (multipart, field "file"): ADMIN-ONLY, non-blocking upload.
 * Admins curate a shared knowledge base that all users can query. Insert a
 * documents row (status pending), enqueue a BullMQ job, return immediately.
 */
documentsRouter.post('/documents', requireAuth, requireAdmin, upload.single('file'), async (req, res, next) => {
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

    await logAudit(req.user.id, 'document.upload', {
      targetType: 'document', targetId: data.id, metadata: { filename: req.file.originalname },
    });
    res.status(202).json({ id: data.id, status: data.status });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /documents/:id/share { email }: share a document with another user
 * (read access). Only the owner may share. We verify ownership via the
 * RLS-scoped client, then use the service-role client to resolve the target's
 * user id by email (RLS would hide other users' profiles) and insert the share.
 */
documentsRouter.post('/documents/:id/share', requireAuth, async (req, res, next) => {
  try {
    const { email } = req.body || {};
    if (!email) return res.status(400).json({ error: 'email is required' });

    // Ownership check through RLS: caller can only see/own this row.
    const { data: doc } = await req.db
      .from('documents').select('id, owner_id').eq('id', req.params.id).single();
    if (!doc || doc.owner_id !== req.user.id) {
      return res.status(404).json({ error: 'Document not found or not owned by you' });
    }

    // Resolve target by email via service role (bypasses profiles RLS).
    const { data: target } = await adminClient()
      .from('profiles').select('id').eq('email', email).single();
    if (!target) return res.status(404).json({ error: 'No user with that email' });
    if (target.id === req.user.id) return res.status(400).json({ error: 'Cannot share with yourself' });

    // Insert the share via RLS client (with check: owner_id = auth.uid()).
    const { error } = await req.db.from('document_shares').insert({
      document_id: doc.id, owner_id: req.user.id, shared_with: target.id,
    });
    if (error && !error.message.includes('duplicate')) {
      return res.status(400).json({ error: error.message });
    }

    await logAudit(req.user.id, 'document.share', {
      targetType: 'document', targetId: doc.id, metadata: { shared_with: email },
    });
    res.json({ shared: true, document_id: doc.id, shared_with: email });
  } catch (err) {
    next(err);
  }
});

/** GET /documents: list the shared knowledge base (all docs; any logged-in user). */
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
