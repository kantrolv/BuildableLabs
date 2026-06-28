import React, { useState } from 'react';
import { supabase } from '../supabase.js';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(mode) {
    setErr('');
    setBusy(true);
    const fn = mode === 'signup'
      ? supabase.auth.signUp({ email, password })
      : supabase.auth.signInWithPassword({ email, password });
    const { error } = await fn;
    if (error) setErr(error.message);
    setBusy(false);
  }

  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 360, margin: '80px auto' }}>
      <h2>Document Q&A — Login</h2>
      <input style={inp} placeholder="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input style={inp} type="password" placeholder="password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <div style={{ display: 'flex', gap: 8 }}>
        <button disabled={busy} onClick={() => submit('login')}>Log in</button>
        <button disabled={busy} onClick={() => submit('signup')}>Sign up</button>
      </div>
      {err && <p style={{ color: 'crimson' }}>{err}</p>}
    </div>
  );
}

const inp = { display: 'block', width: '100%', padding: 8, marginBottom: 8, boxSizing: 'border-box' };
