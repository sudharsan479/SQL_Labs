-- Run this SQL once in your Supabase project's SQL Editor (https://supabase.com/dashboard)
-- to enable QueryLab Cloud Sync with strict per-user Row Level Security.

create table if not exists public.querylab_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  active_database_id text not null,
  active_tab_id text not null,
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  updated_at timestamptz not null default now()
);

create table if not exists public.querylab_databases (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  binary_base64 text not null,
  table_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.querylab_tabs (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  database_id text not null,
  title text not null,
  sql text not null default '',
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.querylab_profiles enable row level security;
alter table public.querylab_databases enable row level security;
alter table public.querylab_tabs enable row level security;

create policy "Users manage own profile"
  on public.querylab_profiles for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users manage own databases"
  on public.querylab_databases for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users manage own tabs"
  on public.querylab_tabs for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
