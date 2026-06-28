import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function AdminPanel({ token }) {
  const [metrics, setMetrics] = useState(null);
  const [lowConf, setLowConf] = useState([]);
  const [rt, setRt] = useState('');
  const [gt, setGt] = useState('');
  const [err, setErr] = useState('');

  async function load() {
    try {
      const m = await api('/admin/metrics', token);
      setMetrics(m);
      setRt(String(m.thresholds.retrievalThreshold));
      setGt(String(m.thresholds.groundednessThreshold));
      setLowConf((await api('/admin/low-confidence', token)).answers);
    } catch (e) { setErr(e.message); }
  }
  useEffect(() => { load(); }, [token]);

  async function saveThresholds() {
    setErr('');
    try {
      await api('/admin/thresholds', token, {
        method: 'PUT',
        body: { retrievalThreshold: Number(rt), groundednessThreshold: Number(gt) },
      });
      await load();
    } catch (e) { setErr(e.message); }
  }

  return (
    <section style={{ marginTop: 24, borderTop: '2px solid #333', paddingTop: 12 }}>
      <h2>Admin dashboard</h2>

      <h3>Metrics</h3>
      {metrics ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <Stat label="Total queries" value={metrics.total_queries} />
          <Stat label="Total tokens" value={metrics.total_tokens} />
          <Stat label="Total cost" value={`$${metrics.total_cost}`} />
          <Stat label="Documents" value={metrics.document_count} />
          <Stat label="Low-confidence" value={metrics.low_confidence_count} />
          <Stat label="Eval accuracy" value={metrics.accuracy ? `${Math.round(metrics.accuracy.pass_rate * 100)}%` : 'not run'} />
        </div>
      ) : <p>Loading metrics…</p>}

      <h3>Quality thresholds</h3>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <label>Retrieval <input style={{ width: 70 }} value={rt} onChange={(e) => setRt(e.target.value)} /></label>
        <label>Groundedness <input style={{ width: 70 }} value={gt} onChange={(e) => setGt(e.target.value)} /></label>
        <button onClick={saveThresholds}>Save</button>
      </div>

      <h3>Low-confidence answers ({lowConf.length})</h3>
      <ul>
        {lowConf.map((a) => (
          <li key={a.id} style={{ marginBottom: 8, fontSize: 14 }}>
            <strong>{a.question}</strong><br />
            <span style={{ color: '#666' }}>
              confidence {fmt(a.confidence)} · retrieval {fmt(a.retrieval_score)} · groundedness {fmt(a.groundedness)}
            </span><br />
            <em>{a.answer}</em>
          </li>
        ))}
        {lowConf.length === 0 && <li>None yet.</li>}
      </ul>
      {err && <p style={{ color: 'crimson' }}>{err}</p>}
    </section>
  );
}

function Stat({ label, value }) {
  return (
    <div style={{ border: '1px solid #ddd', borderRadius: 6, padding: 8 }}>
      <div style={{ fontSize: 12, color: '#666' }}>{label}</div>
      <div style={{ fontSize: 20 }}>{value}</div>
    </div>
  );
}

const fmt = (n) => (n == null ? '—' : Number(n).toFixed(2));
