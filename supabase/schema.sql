create extension if not exists pgcrypto;

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  type text not null check (
    type in ('website', 'python', 'node', 'telegram', 'discord')
  ),
  repo_url text,
  status text not null default 'registered',
  created_at timestamptz not null default now()
);

alter table public.projects enable row level security;

create policy "Users can view their projects"
on public.projects
for select
to authenticated
using (auth.uid() = user_id);

create policy "Users can add their projects"
on public.projects
for insert
to authenticated
with check (auth.uid() = user_id);

create policy "Users can delete their projects"
on public.projects
for delete
to authenticated
using (auth.uid() = user_id);
