import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function UserPanel({ token, role }) {
  const isAdmin = role === 'admin';
  const [docs, setDocs] = useState([]);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState('');

  async function loadDocs() {
    try { setDocs((await api('/documents', token)).documents); } catch (e) { setErr(e.message); }
  }

  // Poll documents so 'pending'/'processing' flip to 'ready' without a refresh.
  useEffect(() => {
    loadDocs();
    const t = setInterval(loadDocs, 3000);
    return () => clearInterval(t);
  }, [token]);

  async function upload() {
    if (!file) return;
    setUploading(true); setErr('');
    try {
      const form = new FormData();
      form.append('file', file);
      await api('/documents', token, { method: 'POST', body: form });
      setFile(null);
      await loadDocs();
    } catch (e) { setErr(e.message); }
    setUploading(false);
  }

  async function ask() {
    if (!question.trim()) return;
    setAsking(true); setErr(''); setResult(null);
    try {
      setResult(await api('/query', token, { method: 'POST', body: { question } }));
    } catch (e) { setErr(e.message); }
    setAsking(false);
  }

  return (
    <section>
      <h3>Knowledge base</h3>
      {isAdmin ? (
        <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          <input type="file" accept=".pdf,.txt,text/plain,application/pdf" onChange={(e) => setFile(e.target.files[0])} />
          <button disabled={!file || uploading} onClick={upload}>{uploading ? 'Uploading…' : 'Upload'}</button>
        </div>
      ) : (
        <p style={{ color: '#666', fontSize: 13 }}>Documents are curated by admins. You can ask questions about any of them below.</p>
      )}
      <ul>
        {docs.map((d) => (
          <li key={d.id}>
            {d.filename} — <em>{d.status}</em>
            {d.status === 'ready' ? ` (${d.chunk_count} chunks)` : ''}
            {d.error ? ` — ${d.error}` : ''}
          </li>
        ))}
        {docs.length === 0 && <li>No documents yet.</li>}
      </ul>

      <h3>Ask a question</h3>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          style={{ flex: 1, padding: 8 }}
          placeholder="Ask something about your documents…"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && ask()}
        />
        <button disabled={asking} onClick={ask}>{asking ? 'Thinking…' : 'Ask'}</button>
      </div>

      {result && <Answer result={result} />}
      {err && <p style={{ color: 'crimson' }}>{err}</p>}
    </section>
  );
}

function Answer({ result }) {
  const pct = Math.round((result.confidence ?? 0) * 100);
  return (
    <div style={{ border: '1px solid #ddd', borderRadius: 6, padding: 12, marginTop: 12 }}>
      <p style={{ margin: '0 0 8px' }}>{result.answer}</p>
      <div style={{ fontSize: 13 }}>
        <span style={{
          padding: '2px 8px', borderRadius: 12, color: '#fff',
          background: result.low_confidence ? '#c0392b' : '#27ae60',
        }}>
          {result.low_confidence ? 'Low confidence' : 'Confident'} · {pct}%
        </span>{' '}
        <span style={{ color: '#666' }}>
          retrieval {fmt(result.retrieval_score)} · groundedness {fmt(result.groundedness)} ·{' '}
          {result.queries_remaining}/10 queries remaining
        </span>
      </div>
      {result.sources?.length > 0 && (
        <details style={{ marginTop: 8 }}>
          <summary>Sources ({result.sources.length})</summary>
          <ol>
            {result.sources.map((s, i) => (
              <li key={i} style={{ fontSize: 13, marginBottom: 6 }}>
                <strong>score {fmt(s.score)}</strong> (doc {s.document_id.slice(0, 8)}…, chunk {s.chunk_index})
                <br />{s.content.slice(0, 200)}{s.content.length > 200 ? '…' : ''}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

const fmt = (n) => (n == null ? '—' : Number(n).toFixed(2));
