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
    <div style={wrap}>
      <div style={card}>
        <div style={{ fontSize: 34, marginBottom: 4 }}>📄</div>
        <h2 style={{ margin: '0 0 4px' }}>Document Q&A</h2>
        <p style={{ margin: '0 0 18px', color: '#6b7280', fontSize: 14 }}>Sign in to ask questions about your documents.</p>
        <input style={inp} placeholder="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input style={inp} type="password" placeholder="password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit('login')} />
        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          <button style={{ flex: 1 }} disabled={busy} onClick={() => submit('login')}>{busy ? '…' : 'Log in'}</button>
          <button style={{ flex: 1, background: '#eef2ff', color: '#4f46e5', boxShadow: 'none' }} disabled={busy} onClick={() => submit('signup')}>Sign up</button>
        </div>
        {err && <p style={{ color: 'crimson', fontSize: 14, marginBottom: 0 }}>{err}</p>}
      </div>
    </div>
  );
}

const wrap = { display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', padding: 16 };
const card = {
  width: '100%', maxWidth: 360, background: '#fff', padding: 28, borderRadius: 18,
  textAlign: 'center', boxShadow: '0 12px 40px rgba(31,37,51,0.12)', border: '1px solid #eef0f6',
};
const inp = { display: 'block', width: '100%', marginBottom: 10 };
