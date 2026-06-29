import React, { useEffect, useState } from 'react';
import { supabase } from './supabase.js';
import { api } from './api.js';
import Login from './components/Login.jsx';
import UserPanel from './components/UserPanel.jsx';
import AdminPanel from './components/AdminPanel.jsx';

export default function App() {
  const [session, setSession] = useState(null);
  const [me, setMe] = useState(null); // { id, email, role }
  const [loading, setLoading] = useState(true);

  // Track the Supabase auth session (persists across reloads).
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  // Whenever we have a session, ask the API who we are (role lives server-side).
  useEffect(() => {
    if (!session) { setMe(null); return; }
    api('/me', session.access_token)
      .then(setMe)
      .catch(() => setMe(null));
  }, [session]);

  if (loading) return <p style={S.page}>Loading…</p>;
  if (!session) return <Login />;

  const token = session.access_token;
  return (
    <div style={S.page}>
      <header style={S.header}>
        <span style={S.brand}>📄 Document Q&A</span>
        <span style={S.userBox}>
          <span style={S.userTag}>
            {me ? me.email : session.user.email}
            {me && <span style={{ ...S.rolePill, ...(me.role === 'admin' ? S.roleAdmin : S.roleUser) }}>{me.role}</span>}
          </span>
          <button onClick={() => supabase.auth.signOut()}>Log out</button>
        </span>
      </header>

      <main style={S.card}>
        <UserPanel token={token} role={me?.role} />
        {me?.role === 'admin' && <AdminPanel token={token} />}
      </main>
    </div>
  );
}

const S = {
  page: { maxWidth: 820, margin: '0 auto', padding: 24 },
  header: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    gap: 12, flexWrap: 'wrap',
    background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
    color: '#fff', padding: '16px 20px', borderRadius: 16,
    boxShadow: '0 8px 24px rgba(99,102,241,0.25)', marginBottom: 20,
  },
  brand: { fontSize: 20, fontWeight: 800, letterSpacing: '-0.02em' },
  userBox: { display: 'flex', alignItems: 'center', gap: 12 },
  userTag: { display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14, opacity: 0.95 },
  rolePill: { fontSize: 11, fontWeight: 700, textTransform: 'uppercase', padding: '2px 8px', borderRadius: 999 },
  roleAdmin: { background: '#fff', color: '#6d28d9' },
  roleUser: { background: 'rgba(255,255,255,0.25)', color: '#fff' },
  card: {
    background: '#fff', borderRadius: 16, padding: '8px 24px 24px',
    boxShadow: '0 6px 24px rgba(31,37,51,0.06)', border: '1px solid #eef0f6',
  },
};
