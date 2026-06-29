# Document Q&A System

A multi-role, Retrieval-Augmented-Generation (RAG) document Q&A platform. **Admins**
upload PDFs/text into a shared knowledge base; **users** ask natural-language questions
and get answers grounded **only** in those documents — each answer carries a **confidence
score**, **source citations**, and is automatically **flagged when the system is likely
hallucinating**. Admins get a dashboard with token usage, cost, eval accuracy, and a
review queue of low-confidence answers.

The single most important capability is **hallucination / garbage detection** — see
[How hallucination detection works](#how-hallucination-detection-works).

---

## Table of contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Roles & access model](#roles--access-model)
- [How hallucination detection works](#how-hallucination-detection-works)
- [The RAG pipeline](#the-rag-pipeline)
- [Async processing](#async-processing)
- [Rate limiting](#rate-limiting)
- [Data model](#data-model)
- [Getting started](#getting-started)
- [Using the app](#using-the-app)
- [API reference](#api-reference)
- [Project structure](#project-structure)
- [Testing](#testing)
- [Key technical decisions](#key-technical-decisions)
- [Deviations from the spec](#deviations-from-the-spec)
- [AI-assisted vs. own judgment](#ai-assisted-vs-own-judgment)
- [Known limitations & next steps](#known-limitations--next-steps)

---

## Features

**Admin**
- Upload PDFs / text (admin-only) into a shared knowledge base
- Metrics dashboard: total queries, token usage, cost, document count, eval accuracy
- Configure quality thresholds at runtime (retrieval & groundedness)
- Review every low-confidence ("hallucinated") answer with its sub-scores
- Audit log of significant actions

**User**
- Ask questions against the shared knowledge base
- Answers with a **confidence score** and **source passages**
- Per-day rate limit, surfaced as "X/10 queries remaining today"

**Cross-cutting**
- **Hallucination detection** — retrieval confidence + an LLM groundedness self-check + refusal detection
- **Multi-tenant isolation (RLS)** — each user sees only their own query history & rate limit; only admins read all queries/metrics or upload
- **Async processing** — uploads return instantly; a background worker does extract → chunk → embed
- **Cost tracking** — every LLM/embedding call's tokens & cost are logged

---

## Tech stack

| Layer            | Choice                                                            |
| ---------------- | ---------------------------------------------------------------- |
| Backend          | Node.js + Express (ESM, `"type": "module"`)                       |
| Frontend         | React + Vite (minimal, functional)                               |
| DB / Auth / RLS  | Supabase (PostgreSQL)                                            |
| Vector store     | **pgvector** inside the same Postgres                            |
| Embeddings       | **Local `all-MiniLM-L6-v2`** via Transformers.js (default); OpenAI `text-embedding-3-small` path retained |
| LLM              | Groq `llama-3.3-70b-versatile`                                   |
| Job queue        | BullMQ + Redis                                                   |

> Embeddings default to a **local** model because the provided OpenAI account had no
> quota — see [Deviations](#deviations-from-the-spec). Both providers output 1536-dim
> vectors, so nothing else changes.

---

## Architecture

```
                          Authorization: Bearer <JWT>
  React (Vite, :5173)  ───────────────────────────────►  Express API (:4000)
        │  Supabase JS (anon key) for login                      │
        │                                                        │  userClient(jwt)  → RLS enforced
        │                                                        ▼
        │                                          Supabase / PostgreSQL + pgvector
        │                                          (profiles, documents, chunks,
        │                                           query_logs, audit_logs)
        │                                                        ▲
        │                                                        │  adminClient (service role)
   ADMIN upload ─► POST /documents                               │  → RLS bypassed
        └─► documents(status=pending) ─► BullMQ (Redis) ─► Worker ┘
                                                  extract → chunk → embed → store → ready

   USER query ─► POST /query
        embed question ─► match_chunks (top-k) ─► Groq (grounded prompt) ─► answer
                       ─► groundedness self-check ─► confidence ─► log to query_logs
```

---

## Roles & access model

Roles are stored in `profiles.role` — `'user'` (default on signup) or `'admin'`.

| Capability                                | User | Admin |
| ----------------------------------------- | :--: | :---: |
| Ask questions (confidence + sources)      |  ✅  |  ✅   |
| See "X/10 queries remaining"              |  ✅  |  ✅   |
| Read the shared knowledge base list       |  ✅  |  ✅   |
| See **own** query history                 |  ✅  |  ✅   |
| **Upload** documents                      |  ❌  |  ✅   |
| Metrics / cost / accuracy dashboard       |  ❌  |  ✅   |
| Low-confidence review list                |  ❌  |  ✅   |
| Configure thresholds                      |  ❌  |  ✅   |
| Audit logs                                |  ❌  |  ✅   |

**Access model (shared knowledge base):** an admin-uploaded document is readable and
queryable by **every logged-in user** — they never download or own the file; they ask in
natural language and the pipeline retrieves the relevant passages. Multi-tenant isolation
(Row-Level Security) is enforced on `query_logs` and the admin endpoints: each user sees
only their own query history and rate limit, and only admins can upload or read
system-wide data.

> Because the corpus is shared and searched together, irrelevant leftover documents reduce
> retrieval quality. Use `node scripts/reset-data.js` to clear documents + logs (keeps
> users) before a clean demo or eval.

To grant admin access: set a profile's `role` to `'admin'` (Supabase Table Editor or
`update profiles set role='admin' where email='...'`), then have that user log out/in.

---

## How hallucination detection works

Every answer gets a `0..1` **confidence** score combining three signals, and is flagged
`low_confidence` when any safety condition trips:

1. **Retrieval confidence** — the best matching chunk's cosine similarity from
   `match_chunks`. Below `RETRIEVAL_THRESHOLD` ⇒ the documents likely don't cover the
   question. If *nothing* is retrieved, we refuse without even calling the LLM.
2. **Groundedness self-check** — after generating the answer, one extra cheap Groq call
   receives `(answer + retrieved context)` and returns a strict `0..1` score for *"is
   every claim in this answer supported by the context?"* This catches the classic
   hallucination: a fluent, confident answer the context doesn't actually support.
   Below `GROUNDEDNESS_THRESHOLD` ⇒ flagged. Skipped on refusals (no claims to verify).
3. **Refusal detection** — if the model says some variant of *"I don't know based on the
   provided documents"*, confidence is forced to `0` and the answer is flagged.

**Confidence blend:**

```
confidence = 0.4 * retrieval + 0.6 * groundedness     (weighted toward groundedness)
```

We deliberately moved off a hard `min()`: the local embedder produces low cosine scores
(~0.15–0.25) even for clearly-correct answers, so `min()` tanked the confidence of
well-grounded answers. The weighted blend lets a strongly-grounded answer read as
confident despite a modest retrieval score, while still rewarding good retrieval.

`low_confidence` is a **separate safety flag** (not simply `confidence < x`): it fires on
a refusal, an unsupported answer (`groundedness < GROUNDEDNESS_THRESHOLD`), or when nothing
relevant was retrieved (`retrieval < RETRIEVAL_THRESHOLD`). All sub-scores
(`retrieval_score`, `groundedness`, `confidence`, `low_confidence`) are stored in
`query_logs` so admins can inspect every flagged answer.

Example behaviour (local embedder, thresholds 0.15 / 0.5):

| Scenario                                   | confidence | low_confidence |
| ------------------------------------------ | :--------: | :------------: |
| Correct answer, modest retrieval (~0.2)    |    0.68    |       no       |
| Correct answer, good retrieval (~0.5)      |    0.80    |       no       |
| Confident but unsupported (groundedness 0.1)|   0.18    |     **yes**    |
| Nothing relevant retrieved                 |    0.02    |     **yes**    |
| Explicit "I don't know"                    |    0.00    |     **yes**    |

---

## The RAG pipeline

`POST /query` with `{ question, document_id? }`:

1. **Rate limit** — count today's `query_logs` rows for the user; reject the 11th.
2. **Embed** the question (same provider/dimension as stored chunks).
3. **Retrieve** — `match_chunks(embedding, k=5)`; runs as the caller so RLS applies.
4. **Ground** — build a prompt instructing Groq to answer ONLY from the provided context,
   or say *"I don't know based on the provided documents."*
5. **Generate** — call Groq, capture token usage.
6. **Score** — groundedness self-check + confidence blend (see above).
7. **Log** — write question, answer, all sub-scores, sources, tokens, cost to `query_logs`.
8. **Respond** — `{ answer, sources[], confidence, low_confidence, retrieval_score, groundedness, queries_remaining }`.

---

## Async processing

Uploads must not block. `POST /documents`:

1. Stores the file and inserts a `documents` row with `status='pending'`.
2. Enqueues a BullMQ job and returns `202 { id, status }` immediately.

The **worker** (`npm run worker`) then: `processing` → extract text (pdf-parse) → chunk
(~800 tokens, ~100 overlap) → embed in batches → insert `chunks` with `owner_id` →
`status='ready'` + `chunk_count`. On failure it records `status='failed'` + the error and
retries with exponential backoff.

---

## Rate limiting

A per-user daily cap (`DAILY_QUERY_LIMIT`, default 10). It counts today's rows in
`query_logs` for the user (the same table that powers metrics — no separate counter to
drift), using the RLS-scoped client so the count is naturally per-user. Every `/query`
response includes `queries_remaining`; the 11th request returns `429`.

---

## Data model

| Table          | Purpose                                                                 |
| -------------- | ----------------------------------------------------------------------- |
| `profiles`     | Extends `auth.users` with `role` (`user`/`admin`); auto-created by trigger |
| `documents`    | One row per upload; `status` drives the async pipeline                    |
| `chunks`       | Text chunks + `vector(1536)` embedding; `owner_id` duplicated for RLS     |
| `query_logs`   | Every query: answer, confidence sub-scores, sources, tokens, cost        |
| `audit_logs`   | Append-only record of significant actions                                |
| `document_shares` | Per-document sharing (legacy; superseded by the shared-corpus model)  |

`match_chunks(query_embedding, match_count)` returns the most similar chunks by cosine
distance and runs as the calling user, so RLS still governs what each user can match.

SQL lives in `db/` and is applied **in order**: `schema.sql` → `phase7.sql` → `model_b.sql`.

---

## Getting started

### Prerequisites
- Node.js ≥ 20
- A Supabase project (free tier is fine)
- Redis (e.g. via Docker)
- A Groq API key (`GROQ_API_KEY`). OpenAI key optional (only if `EMBEDDING_PROVIDER=openai`).

### 1. Database
In the Supabase SQL Editor, run these files **in order**:
```
db/schema.sql      # pgvector, tables, RLS, match_chunks()
db/phase7.sql      # document_shares + audit_logs
db/model_b.sql     # shared-corpus read policies + admin-only upload
```

### 2. Backend
```bash
npm install
cp .env.example .env        # fill in Supabase + Groq keys (see below)
docker run -d -p 6379:6379 redis:7-alpine   # Redis for BullMQ

npm run dev                 # API  → http://localhost:4000
npm run worker              # background document processor (separate terminal)
```

`.env` (key ones):
```
PORT=4000
SUPABASE_URL=...
SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
EMBEDDING_PROVIDER=local            # 'local' (default) or 'openai'
OPENAI_API_KEY=                     # only needed for EMBEDDING_PROVIDER=openai
GROQ_API_KEY=...
GROQ_MODEL=llama-3.3-70b-versatile
REDIS_URL=redis://localhost:6379
RETRIEVAL_THRESHOLD=0.15            # ~0.35 if using OpenAI embeddings
GROUNDEDNESS_THRESHOLD=0.5
DAILY_QUERY_LIMIT=10
```

Sanity check: `curl http://localhost:4000/health` → `{"status":"ok",...}`.
Schema check: `node scripts/check-supabase.js`.

### 3. Frontend
```bash
cd frontend
npm install
cp .env.example .env        # VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_API_URL
npm run dev                 # UI → http://localhost:5173
```

---

## Using the app

1. **Disable email confirmation** in Supabase (Authentication → Sign In/Providers → Email)
   so signups work instantly without confirmation emails.
2. Open http://localhost:5173 and **sign up** an account (defaults to `user`).
3. **Promote it to admin**: Supabase → Table Editor → `profiles` → set `role='admin'`,
   then log out/in.
4. As **admin**: upload a PDF/`.txt`; it goes `pending → processing → ready`.
5. As a **user** (sign up a second account): ask a question → see the answer, confidence,
   sources, and remaining-query count.

---

## API reference

| Method | Path | Who | Purpose |
| ------ | ---- | --- | ------- |
| GET  | `/health`                | public | liveness check |
| POST | `/auth/signup`, `/auth/login` | public | auth (or use the Supabase SDK on the client) |
| GET  | `/me`                    | auth   | current user + role |
| POST | `/documents`             | **admin** | upload (multipart `file`), async → `202` |
| GET  | `/documents`             | auth   | list the shared knowledge base |
| POST | `/documents/:id/share`   | owner  | share a doc (legacy; superseded by shared corpus) |
| POST | `/query`                 | auth   | RAG answer + confidence + sources |
| GET  | `/admin/metrics`         | admin  | tokens, cost, counts, eval accuracy, thresholds |
| GET  | `/admin/low-confidence`  | admin  | flagged answers + sub-scores |
| PUT  | `/admin/thresholds`      | admin  | tune retrieval/groundedness thresholds |
| GET  | `/admin/audit-logs`      | admin  | recent audit entries |

---

## Project structure

```
src/
  app.js                 Express app factory (CORS, routes, error handler)
  index.js               API bootstrap
  config/env.js          validated config (fail-fast on bad numbers, warn on missing keys)
  middleware/auth.js     requireAuth (JWT → role → RLS-scoped req.db), requireAdmin
  routes/
    auth.js              signup / login / me
    documents.js         upload (admin-only) + list + share
    query.js             the RAG pipeline
    admin.js             metrics / low-confidence / thresholds / audit-logs
  lib/
    supabase.js          two clients: userClient(jwt) [RLS] + adminClient [service role]
    embeddings.js        provider switch (local | openai)
    localEmbedder.js     MiniLM via Transformers.js, zero-padded 384→1536
    openai.js            OpenAI embeddings (+ cost)
    groq.js              Groq chat client (OpenAI-compatible) + cost
    groundedness.js      LLM self-check (0..1 supportedness)
    confidence.js        confidence blend + low_confidence flag + refusal detection
    chunk.js             ~800-token / ~100-overlap chunker
    extract.js           PDF / text extraction
    queue.js             BullMQ queue + Redis connection
    rateLimit.js         per-user daily limit (counts query_logs)
    settings.js          runtime-tunable thresholds
    pricing.js           per-token cost map
    retry.js             exponential backoff for external calls
    audit.js             best-effort audit writes
  worker/index.js        BullMQ worker: extract → chunk → embed → store
db/                      schema.sql, phase7.sql, model_b.sql
evals/                   questions.json, run.js (LLM-as-judge), sample.txt
scripts/                 manual test + utility scripts
frontend/                React + Vite app
```

---

## Testing

With the API + worker running (note: these scripts seed test users — don't run them
against a database you're about to submit clean):

```bash
node scripts/test-auth.js     # signup/login/roles, /me 401 vs 200
node scripts/test-rls.js      # isolation: user upload 403 + query-history isolation
node scripts/test-upload.js   # async upload (admin) → ready with embedded chunks
node scripts/test-query.js    # admin uploads → USER queries shared corpus; in/out-of-doc
node scripts/test-admin.js    # metrics / low-confidence / thresholds / 403
node scripts/test-phase7.js   # audit logs (+ admin-only access)
npm run eval                  # accuracy eval (LLM-as-judge) → 5/5, writes results.json
node scripts/reset-data.js    # wipe documents/chunks/logs for a clean corpus (keeps users)
```

---

## Key technical decisions

**Node vs Python.** Node.js + Express, per spec. One language across API, worker, and
eval harness; native async fits the I/O-bound workload (DB, embeddings, LLM calls).

**PostgreSQL + pgvector vs Pinecone.** The hard requirement is per-user isolation via RLS.
Keeping embeddings in the same Postgres lets **RLS govern similarity search too** — a user
can only ever match chunks they're allowed to see. A separate vector DB would split data
across two systems with no shared access control: sync complexity + cross-user leak risk.
Pinecone's scale advantage doesn't apply at this size.

**RLS vs app-layer filtering.** The database enforces isolation on every query, even if the
API has a bug. The backend calls Supabase with each request's user JWT so `auth.uid()`
resolves to the logged-in user and policies apply automatically.

**Two Supabase clients.** `userClient(jwt)` (anon key + user JWT) keeps RLS **enforced**
for all normal requests. `adminClient` (service-role key) **bypasses** RLS and is used only
in the worker (which has no JWT) and admin-wide metrics. The service key never reaches the
frontend.

**Sync vs async.** Uploads are async (BullMQ) so the request returns immediately; extract +
embed can take seconds. Queries are synchronous request/response since the user waits on the
answer.

**Env validation.** `config/env.js` fails fast on malformed numeric settings but only warns
on missing service credentials, so the app boots and `/health` responds before every
integration is configured; each client hard-requires its own keys lazily.

---

## Deviations from the spec

**Embeddings: local model instead of OpenAI.** The provided OpenAI account returned
`429 insufficient_quota`, so the default `EMBEDDING_PROVIDER=local` uses `all-MiniLM-L6-v2`
(384-dim) via Transformers.js — free, in-process, no API key. Its 384-dim output is
**zero-padded to 1536** to fit the `vector(1536)` column; cosine similarity is invariant to
shared zero-padding, so retrieval scores are exact and the schema is unchanged. The OpenAI
path is fully wired in — set `EMBEDDING_PROVIDER=openai` with a funded key to switch back.

Because MiniLM's cosine scores run lower than OpenAI's, `RETRIEVAL_THRESHOLD` defaults to
`0.15` (use ~0.35 for OpenAI), and the confidence formula uses a weighted blend rather than
`min()`. Both are tunable; the threshold is also adjustable at runtime via
`PUT /admin/thresholds`.

**Upload scope.** Per the role spec ("admins upload, users ask"), upload is **admin-only**
and documents form a shared knowledge base every user can query. (Per-document sharing from
an earlier phase still exists but is superseded by this model.)

---

## AI-assisted vs. own judgment

**AI-assisted (boilerplate & scaffolding):** Express route/middleware boilerplate, React
component shells, the test scripts, SQL transcription from the spec, and first drafts of doc
comments — all reviewed and adjusted, not accepted blindly.

**Own judgment (the decisions that matter):**
- The **two-client RLS model** and proving isolation with an end-to-end test, including the
  similarity-search leak case — not just document rows.
- **Confidence design**: combining retrieval + a groundedness self-check + refusal
  detection, the weighted-blend recalibration after the embedder swap, and storing every
  sub-score for admin inspection.
- **Embedding deviation under constraint**: when OpenAI hit a quota wall, swapping to a
  local embedder *and* zero-padding 384→1536 to keep the schema and cosine math intact,
  behind a provider switch so the OpenAI path stays available.
- **Pipeline boundaries**: non-blocking upload + worker, where `adminClient` is/isn't
  appropriate, folding the self-check's cost into logged usage, and short-circuiting
  refusals to avoid wasted LLM calls.

---

## Known limitations & next steps

- Runtime thresholds are in-memory (reset on restart); a `settings` table would persist them
  and share across processes.
- Metrics aggregate `query_logs` in JS — fine at this scale; a SQL aggregate/RPC scales better.
- Embedding cost during upload isn't stored per-document (no column in the fixed schema);
  only query-time tokens/cost land in `query_logs`.
- Shared-corpus retrieval quality depends on a clean corpus; with many mixed documents, a
  per-document or per-collection filter on `match_chunks` would improve precision.
- Local MiniLM is lighter than OpenAI's embedder; switch to `EMBEDDING_PROVIDER=openai`
  (and raise the threshold) for higher retrieval quality.




https://github.com/user-attachments/assets/cb3bb73d-2716-416e-b3f9-9eff1ce20735





  
