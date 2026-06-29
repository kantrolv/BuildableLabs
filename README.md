# Document Q&A System

A multi-role Retrieval-Augmented-Generation (RAG) system. Admins and users upload
PDFs/text; users ask questions and get answers **grounded only in their own uploaded
documents**, with a confidence score and source citations. Low-confidence
(potentially hallucinated) answers are flagged and surfaced to admins.

## Status checklist

- [x] **Phase 0** — Scaffold (Express ESM, `/health`, env validation, README)
- [x] **Phase 1** — Database schema + RLS + `match_chunks()`
- [x] **Phase 2** — Auth + roles + RLS-scoped client middleware
- [x] **Phase 3** — Async upload pipeline (BullMQ worker: extract → chunk → embed)
- [x] **Phase 4** — Query pipeline (RAG)
- [x] **Phase 5** — Confidence / hallucination detection
- [x] **Phase 6** — Rate limiting + admin metrics + accuracy eval
- [x] **Phase 7** — Advanced (sharing, audit logs, retries)
- [x] **Phase 8** — Minimal React frontend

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

## Roles & access model

**Admins** curate a single **shared knowledge base** and have oversight; **users** query
it. Concretely:

- **Admin:** upload PDFs/text (admin-only), view metrics (tokens, cost, eval accuracy,
  counts), configure quality thresholds, review low-confidence (hallucinated) answers,
  read audit logs.
- **User:** ask questions against the shared corpus, get answers with confidence +
  sources, see their rate limit ("X/10 queries remaining today").

A document uploaded by an admin is readable/queryable by **every logged-in user** — they
never download or own the file; they ask in natural language and the RAG pipeline
retrieves the relevant passages. Multi-tenant isolation (RLS) is enforced on `query_logs`
and the admin endpoints: each user sees only their own query history and rate limit, and
only admins can read all queries/metrics or upload documents. (DDL: `db/model_b.sql`.)

Role lives in `profiles.role` (`'user'` default, set `'admin'` to grant access). Note:
because the corpus is shared and searchable together, leftover/irrelevant documents hurt
retrieval quality — use `node scripts/reset-data.js` to clear documents + logs (keeps
users) before a clean eval or demo.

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

## Deviations from the locked spec

**Embeddings: local Transformers.js instead of OpenAI (documented deviation).**
The provided OpenAI account returned `429 insufficient_quota`, so the default
`EMBEDDING_PROVIDER=local` uses `all-MiniLM-L6-v2` (384-dim) running in-process via
Transformers.js — free, no API key. Its 384-dim output is **zero-padded to 1536** to
fit the `vector(1536)` column; cosine similarity is invariant to shared zero-padding, so
retrieval scores are exact and the schema is unchanged. The OpenAI path is still wired
in: set `EMBEDDING_PROVIDER=openai` with a funded key to switch back, no other changes.

Note: MiniLM's cosine scores run lower than OpenAI's (~0.15–0.25 for correct matches),
so `RETRIEVAL_THRESHOLD` is set to `0.15` for the local model (use ~0.35 for OpenAI). The
threshold is also admin-tunable at runtime via `PUT /admin/thresholds`.

## How hallucination detection works (the headline feature)

Every answer gets a 0..1 **confidence** score from three signals, and is flagged
`low_confidence` when any of them fail:

1. **Retrieval confidence** — the best chunk's cosine similarity from `match_chunks`.
   If it's below `RETRIEVAL_THRESHOLD` (admin-configurable), the documents likely don't
   cover the question, so we flag it. (If *nothing* is retrieved we refuse without even
   calling the LLM.)
2. **Groundedness self-check** — after the answer is generated, one extra cheap Groq
   call receives `(answer + retrieved context)` and returns a strict 0..1 score for "is
   every claim in this answer supported by the context?". This catches the classic
   hallucination: a confident, fluent answer that the context doesn't actually support.
   Below `GROUNDEDNESS_THRESHOLD` → flagged. Skipped on refusals (no claims to verify).
3. **Refusal detection** — if the model itself says some variant of "I don't know based
   on the provided documents", confidence is forced to 0 and the answer is flagged.

**Blend:** `confidence = 0.4 * retrieval + 0.6 * groundedness` (weighted toward
groundedness). We originally used `min()` but the local MiniLM embedder produces low
cosine scores (~0.15–0.25) even for clearly-correct answers, so `min()` tanked the
confidence of well-grounded answers. The weighted blend lets a strongly-grounded answer
read as confident despite a modest retrieval score, while still rewarding good retrieval.

`low_confidence` is a **separate safety flag** (not just `confidence < x`): it fires for a
refusal, an answer the groundedness check finds unsupported (`< GROUNDEDNESS_THRESHOLD`),
or one where nothing relevant was retrieved (`< RETRIEVAL_THRESHOLD`). All sub-scores
(`retrieval_score`, `groundedness`, `confidence`, `low_confidence`) are stored in
`query_logs` so admins can inspect every flagged answer.

## Setup

```bash
npm install
cp .env.example .env   # fill in Supabase / OpenAI / Groq keys
npm run dev            # API on http://localhost:4000
# later: npm run worker  (BullMQ document processor)
```

Database: run `db/schema.sql`, then `db/phase7.sql`, then `db/model_b.sql` in the
Supabase SQL Editor (in that order).
Redis (for BullMQ): `docker run -d -p 6379:6379 redis:7-alpine`.

### Run the full stack

```bash
# 1) Redis
docker run -d -p 6379:6379 redis:7-alpine

# 2) Backend (two processes)
npm run dev        # API   :4000
npm run worker     # BullMQ document processor

# 3) Frontend
cd frontend && npm install && cp .env.example .env   # set VITE_SUPABASE_* + VITE_API_URL
npm run dev        # UI :5173
```

Open http://localhost:5173 — sign up / log in, upload a PDF or .txt, ask a question, and
see the answer with confidence, sources, and remaining-query count. An admin account
(set `role='admin'` in the `profiles` table) additionally sees the metrics dashboard,
low-confidence list, and threshold controls.

### Test scripts (backend)

With the API + worker running:

```bash
node scripts/test-auth.js     # signup/login/roles, /me 401 vs 200
node scripts/test-rls.js      # Model B isolation: user upload 403 + query-log isolation
node scripts/test-upload.js   # async upload (admin) -> ready with embedded chunks
node scripts/test-query.js    # admin uploads -> USER queries shared corpus; in/out-of-doc
node scripts/test-admin.js    # metrics / low-confidence / thresholds / 403
node scripts/test-phase7.js   # audit logs (+ admin-only access)
node scripts/reset-data.js    # wipe documents/chunks/logs for a clean corpus (keeps users)
npm run eval                  # accuracy eval (LLM-as-judge), writes results.json
```

### API endpoints

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| POST | `/auth/signup`, `/auth/login` | public | auth (or use Supabase SDK directly) |
| GET | `/me` | auth | current user + role |
| POST | `/documents` | **admin** | upload (multipart `file`), async |
| GET | `/documents` | auth | list the shared knowledge base |
| POST | `/documents/:id/share` | owner | share a doc (legacy; superseded by shared corpus) |
| POST | `/query` | auth | RAG answer + confidence + sources |
| GET | `/admin/metrics` | admin | tokens, cost, counts, eval accuracy |
| GET | `/admin/low-confidence` | admin | flagged answers + sub-scores |
| PUT | `/admin/thresholds` | admin | tune retrieval/groundedness thresholds |
| GET | `/admin/audit-logs` | admin | recent audit entries |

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

**AI-assisted (boilerplate & scaffolding):** Express route/middleware boilerplate, the
React component shells, the test scripts, SQL transcription from the spec, and first
drafts of doc comments. These were reviewed and adjusted, not accepted blindly.

**Own judgment (the decisions that matter):**
- The **two-client RLS model** and proving it with an end-to-end isolation test
  (`scripts/test-rls.js`) including the similarity-search leak case — not just doc rows.
- **Confidence design**: combining retrieval + groundedness via `min()` (not average),
  with refusal detection, and storing every sub-score for admin inspection.
- **Embedding deviation under constraint**: when the OpenAI account hit a quota wall, the
  call to swap to a local embedder *and* zero-pad 384→1536 to keep the schema and cosine
  math intact, behind a provider switch so the OpenAI path stays available.
- **Pipeline boundaries**: non-blocking upload + worker, where `adminClient` is/ isn't
  appropriate, folding the groundedness self-check's cost into logged usage, and
  short-circuiting refusals to avoid wasted LLM calls.

## Known limitations / next steps

- Runtime thresholds are in-memory (reset on restart); a `settings` table would persist
  them and share across processes.
- Metrics aggregate `query_logs` in JS — fine here, but a SQL aggregate/RPC scales better.
- Embedding cost during upload isn't stored per-document (no column in the fixed schema);
  only query-time tokens/cost land in `query_logs`.
- Local MiniLM retrieval scores run lower than OpenAI's, so the retrieval threshold needs
  tuning down (~0.25) for the local provider.
