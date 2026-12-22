-- Esquema shop mínimo num Postgres LOCAL, para os testes. As colunas e regras de shop.listings e shop.settings são as de produção.
\set ON_ERROR_STOP 1
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
alter role service_role bypassrls; -- como no Supabase
drop schema if exists shop cascade;
create schema shop;
grant usage on schema shop to service_role, anon;
-- como no Supabase: por omissão a service role recebe tudo nas tabelas novas
alter default privileges in schema shop grant all on tables to service_role;
create table shop.settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
create table shop.listings (
  id uuid primary key default gen_random_uuid(), slug text not null unique, title text not null check (char_length(title) <= 140), description text not null,
  tags text[] not null default '{}', price numeric not null check (price > 0), niche text, problem text, taxonomy_id int, image_drive_ids text[] not null default '{}',
  xlsx_drive_id text, sheets_drive_id text, delivery_drive_id text, drive_folder_id text,
  status text not null default 'ready' check (status in ('ready', 'sending', 'draft', 'publish', 'active', 'failed', 'archived')),
  etsy_listing_id bigint, etsy_error text, created_at timestamptz not null default now(), sent_at timestamptz, updated_at timestamptz not null default now(),
  short_name text, format text, deliverables jsonb not null default '[]', steps text[], family text, expectation text, rationale text
);
\ir ../supabase/migrations/20261215_plan.sql
\ir ../supabase/migrations/20261221_team_room.sql
\ir ../supabase/migrations/20261222_team_meetings.sql
\ir ../supabase/migrations/20261223_gemini_calls.sql
\ir ../supabase/migrations/20261224_gemini_presence.sql
\ir ../supabase/migrations/20261225_gemini_antigravity.sql
\ir ../supabase/migrations/20261226_gemini_producao.sql
\ir ../supabase/migrations/20261228_gemini_claude_tarefas.sql
