-- Model B migration — shared global knowledge base.
-- Run AFTER db/schema.sql and db/phase7.sql. Idempotent / safe to re-run.
--
-- Change of model: admins curate ONE shared corpus that every authenticated
-- user can query. So documents + chunks become readable by any logged-in user,
-- and only admins may INSERT documents. Per-user isolation now lives on
-- query_logs (each user sees only their own query history + rate limit) and on
-- the admin-only metrics endpoints. Unauthenticated requests (anon key, no JWT)
-- still see nothing because auth.uid() is null for them.

-- Documents: any logged-in user can READ; only admins can INSERT.
drop policy if exists documents_select on documents;
create policy documents_select on documents for select
  using ( auth.uid() is not null );

drop policy if exists documents_insert on documents;
create policy documents_insert on documents for insert
  with check ( is_admin() );

-- Chunks: any logged-in user can READ (so match_chunks searches the whole
-- corpus for everyone). Inserts come from the worker via the service-role
-- client, which bypasses RLS, so no user insert policy is needed here.
drop policy if exists chunks_select on chunks;
create policy chunks_select on chunks for select
  using ( auth.uid() is not null );

-- query_logs policies are unchanged (user_id = auth.uid() or is_admin()):
-- this is where multi-tenant isolation is demonstrated under Model B.
