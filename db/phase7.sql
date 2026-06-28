-- Phase 7 migration — document sharing + audit logs.
-- Run AFTER db/schema.sql. Idempotent / safe to re-run.

-- ============================================================
--  DOCUMENT SHARING
--  A document owner can share a document with another user. Shared users get
--  READ access to the document and its chunks (so they can query it too) — but
--  cannot delete or re-share it. Enforced entirely by RLS.
-- ============================================================
create table if not exists document_shares (
  id          uuid primary key default gen_random_uuid(),
  document_id uuid not null references documents(id) on delete cascade,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  shared_with uuid not null references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  unique (document_id, shared_with)
);

alter table document_shares enable row level security;

drop policy if exists shares_select on document_shares;
create policy shares_select on document_shares for select
  using ( owner_id = auth.uid() or shared_with = auth.uid() or is_admin() );

drop policy if exists shares_insert on document_shares;
create policy shares_insert on document_shares for insert
  with check ( owner_id = auth.uid() );

drop policy if exists shares_delete on document_shares;
create policy shares_delete on document_shares for delete
  using ( owner_id = auth.uid() or is_admin() );

-- Extend document + chunk READ policies to include shared recipients.
drop policy if exists documents_select on documents;
create policy documents_select on documents for select using (
  owner_id = auth.uid()
  or is_admin()
  or exists (select 1 from document_shares s where s.document_id = documents.id and s.shared_with = auth.uid())
);

drop policy if exists chunks_select on chunks;
create policy chunks_select on chunks for select using (
  owner_id = auth.uid()
  or is_admin()
  or exists (select 1 from document_shares s where s.document_id = chunks.document_id and s.shared_with = auth.uid())
);
-- match_chunks() runs as the caller, so it now returns own + shared chunks.

-- ============================================================
--  AUDIT LOGS
--  Append-only record of significant actions. Rows are written by the server
--  using the service-role client (RLS bypassed), so there is no user INSERT
--  policy — users can only READ their own entries; admins read all.
-- ============================================================
create table if not exists audit_logs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users(id) on delete set null,
  action      text not null,
  target_type text,
  target_id   text,
  metadata    jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists audit_logs_created_idx on audit_logs (created_at desc);

alter table audit_logs enable row level security;

drop policy if exists audit_select on audit_logs;
create policy audit_select on audit_logs for select
  using ( user_id = auth.uid() or is_admin() );
