const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

/**
 * Thin fetch wrapper that attaches the Bearer token and parses JSON.
 * FormData bodies are sent as-is (browser sets the multipart boundary);
 * object bodies are JSON-encoded.
 */
export async function api(path, token, { method = 'GET', body } = {}) {
  const headers = { Authorization: `Bearer ${token}` };
  let payload = body;
  if (body && !(body instanceof FormData)) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${API}${path}`, { method, headers, body: payload });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
