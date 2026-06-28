# Document Q&A System

A multi-role Retrieval-Augmented-Generation (RAG) system. Admins and users upload
PDFs/text; users ask questions and get answers **grounded only in their own uploaded
documents**, with a confidence score and source citations. Low-confidence
(potentially hallucinated) answers are flagged and surfaced to admins.

## Status checklist

- [x] **Phase 0** — Scaffold (Express ESM, `/health`, env validation, README)
- [ ] **Phase 1** — Database schema + RLS + `match_chunks()`
- [ ] **Phase 2** — Auth + roles + RLS-scoped client middleware
- [ ] **Phase 3** — Async upload pipeline (BullMQ worker: extract → chunk → embed)
- [ ] **Phase 4** — Query pipeline (RAG)
- [ ] **Phase 5** — Confidence / hallucination detection
- [ ] **Phase 6** — Rate limiting + admin metrics + accuracy eval
- [ ] **Phase 7** — Advanced (sharing, audit logs, retries)
- [ ] **Phase 8** — Minimal React frontend

## Tech stack

| Layer            | Choice                                            |
| ---------------- | ------------------------------------------------- |
| Backend          | Node.js + Express (ESM)                            |
| Frontend         | React (minimal)                                   |
| DB / Auth / RLS  | Supabase (Postgres)                               |
| Vector store     | pgvector (same Postgres)                           |
| Embeddings       | OpenAI `text-embedding-3-small` (1536 dims)        |
| LLM              | Groq `llama-3.3-70b-versatile`                     |
| Job queue        | BullMQ + Redis                                     |

## Key technical decisions

**pgvector over Pinecone.** The hard requirement is per-user document isolation via
RLS. Keeping embeddings in the same Postgres lets RLS govern similarity search too — a
user can only ever match their own chunks. A separate vector DB would split data across
two systems with no shared access control: sync complexity + cross-user leak risk.
Pinecone's scale advantage doesn't apply at this size.

**RLS over app-layer filtering.** The database enforces isolation on every query, even
if the API layer has a bug. The backend calls Supabase with each request's user JWT so
`auth.uid()` resolves to the logged-in user and policies apply automatically.

**Two Supabase clients (added in Phase 2).** `userClient(jwt)` uses the anon key + the
user's JWT so RLS *is* enforced (all normal per-user requests). `adminClient` uses the
service-role key and *bypasses* RLS — used only in background workers and admin-wide
metrics. The service key never reaches the frontend.

**Env validation.** `src/config/env.js` fails fast on malformed numeric settings but
only warns on missing service credentials, so the scaffold boots and `/health` responds
before all integrations are configured; each client hard-requires its own keys lazily.

## Setup

```bash
npm install
cp .env.example .env   # fill in Supabase / OpenAI / Groq keys
npm run dev            # API on http://localhost:4000
# later: npm run worker  (BullMQ document processor)
```

Verify: `curl http://localhost:4000/health` → `{"status":"ok",...}`

## Architecture

```
Client (React) ──JWT──> Express API ──RLS (user JWT)──> Supabase/Postgres + pgvector
                            │
   upload ─> documents(pending) ─> BullMQ/Redis ─> Worker (service role)
                            │                         extract → chunk → embed → store
   query ─> embed Q ─> match_chunks (RLS) ─> Groq answer ─> confidence ─> query_logs
```

## AI-assisted vs. own judgment

_(to be filled in before submission)_
