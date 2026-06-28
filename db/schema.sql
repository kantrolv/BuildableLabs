-- Document Q&A System — schema (run verbatim in the Supabase SQL editor)
-- Safe to re-run: every object uses create-if-not-exists / create-or-replace
-- and policies are dropped before recreate.

-- 1) Enable pgvector
create extension if not exists vector;

-- PROFILES: extends auth.users with a role
create table if not exists profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text,
  role       text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now()
);

create or replace function handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function handle_new_user();

-- DOCUMENTS
create table if not exists documents (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users(id) on delete cascade,
  filename    text not null,
  status      text not null default 'pending'
              check (status in ('pending','processing','ready','failed')),
  error       text,
  chunk_count int  not null default 0,
  created_at  timestamptz not null default now()
);

-- CHUNKS (owner_id duplicated so RLS isolates similarity search without a join)
create table if not exists chunks (
  id           uuid primary key default gen_random_uuid(),
  document_id  uuid not null references documents(id) on delete cascade,
  owner_id     uuid not null references auth.users(id) on delete cascade,
  chunk_index  int  not null,
  content      text not null,
  embedding    vector(1536),
  created_at   timestamptz not null default now()
);

create index if not exists chunks_embedding_idx
  on chunks using hnsw (embedding vector_cosine_ops);

-- QUERY LOGS (powers BOTH rate limiting AND admin metrics)
create table if not exists query_logs (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade,
  question          text not null,
  answer            text,
  confidence        numeric,
  retrieval_score   numeric,
  groundedness      numeric,
  low_confidence    boolean not null default false,
  sources           jsonb,
  prompt_tokens     int  not null default 0,
  completion_tokens int  not null default 0,
  cost              numeric not null default 0,
  created_at        timestamptz not null default now()
);

create index if not exists query_logs_user_day_idx on query_logs (user_id, created_at);

-- RLS
alter table profiles    enable row level security;
alter table documents   enable row level security;
alter table chunks      enable row level security;
alter table query_logs  enable row level security;

create or replace function is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

drop policy if exists profiles_select on profiles;
create policy profiles_select on profiles for select using ( id = auth.uid() or is_admin() );
drop policy if exists profiles_update_own on profiles;
create policy profiles_update_own on profiles for update using ( id = auth.uid() );

drop policy if exists documents_select on documents;
create policy documents_select on documents for select using ( owner_id = auth.uid() or is_admin() );
drop policy if exists documents_insert on documents;
create policy documents_insert on documents for insert with check ( owner_id = auth.uid() );
drop policy if exists documents_delete on documents;
create policy documents_delete on documents for delete using ( owner_id = auth.uid() or is_admin() );

drop policy if exists chunks_select on chunks;
create policy chunks_select on chunks for select using ( owner_id = auth.uid() or is_admin() );
drop policy if exists chunks_insert on chunks;
create policy chunks_insert on chunks for insert with check ( owner_id = auth.uid() );

drop policy if exists query_logs_select on query_logs;
create policy query_logs_select on query_logs for select using ( user_id = auth.uid() or is_admin() );
drop policy if exists query_logs_insert on query_logs;
create policy query_logs_insert on query_logs for insert with check ( user_id = auth.uid() );

-- SIMILARITY SEARCH (runs as the caller, so RLS still restricts to their chunks)
create or replace function match_chunks(query_embedding vector(1536), match_count int default 5)
returns table (id uuid, document_id uuid, chunk_index int, content text, score float)
language sql stable as $$
  select c.id, c.document_id, c.chunk_index, c.content,
         1 - (c.embedding <=> query_embedding) as score
  from chunks c
  where c.embedding is not null
  order by c.embedding <=> query_embedding
  limit match_count;
$$;
