import express from 'express';
import cors from 'cors';
import { authRouter } from './routes/auth.js';
import { documentsRouter } from './routes/documents.js';
import { queryRouter } from './routes/query.js';
import { adminRouter } from './routes/admin.js';

/**
 * Builds the Express app. Kept separate from the server bootstrap (index.js)
 * so it can be imported by tests without binding a port.
 */
export function createApp() {
  const app = express();
  // Allow the React dev server (and any origin in this take-home) to call the
  // API with the Bearer token. Tighten the origin allowlist for production.
  app.use(cors());
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', uptime: process.uptime() });
  });

  app.use(authRouter);
  app.use(documentsRouter);
  app.use(queryRouter);
  app.use(adminRouter);

  // Centralised error handler — every route's thrown error lands here.
  // (Async route handlers should forward errors via next(err).)
  app.use((err, _req, res, _next) => {
    console.error('[error]', err);
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'Internal Server Error' });
  });

  return app;
}
