import { Router } from 'express';
import { anonClient } from '../lib/supabase.js';
import { requireAuth } from '../middleware/auth.js';

/**
 * Auth routes. In production the frontend would talk to the Supabase JS SDK
 * directly for signup/login; we also expose thin server endpoints so the API
 * is testable end-to-end with curl and so the take-home is self-contained.
 */
export const authRouter = Router();

authRouter.post('/auth/signup', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'email and password required' });

    const { data, error } = await anonClient().auth.signUp({ email, password });
    if (error) return res.status(400).json({ error: error.message });

    // session may be null if email confirmation is on; surface both.
    res.status(201).json({
      user: data.user ? { id: data.user.id, email: data.user.email } : null,
      access_token: data.session?.access_token ?? null,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/auth/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'email and password required' });

    const { data, error } = await anonClient().auth.signInWithPassword({ email, password });
    if (error) return res.status(401).json({ error: error.message });

    res.json({
      user: { id: data.user.id, email: data.user.email },
      access_token: data.session.access_token,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ id: req.user.id, email: req.user.email, role: req.role });
});
