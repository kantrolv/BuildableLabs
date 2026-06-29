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
        <strong>Document Q&A</strong>
        <span>
          {me ? `${me.email} (${me.role})` : session.user.email}{' '}
          <button onClick={() => supabase.auth.signOut()}>Log out</button>
        </span>
      </header>

      <UserPanel token={token} role={me?.role} />
      {me?.role === 'admin' && <AdminPanel token={token} />}
    </div>
  );
}

const S = {
  page: { fontFamily: 'system-ui, sans-serif', maxWidth: 760, margin: '0 auto', padding: 16 },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #ddd', paddingBottom: 8, marginBottom: 16 },
};
