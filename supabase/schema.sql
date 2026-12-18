-- Gironza (P03): one row per account in the shared Supabase project of the portfolio apps.
-- Holds the same three things as the backup file: debate_state, saved_participants, custom_genres.
-- API keys and AI connections are never sent.
create table public.p03_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data->'saved_participants') is not distinct from 'array'),
  updated_at timestamptz not null default now()
);

alter table public.p03_state enable row level security;
revoke all on public.p03_state from public, anon, authenticated;
grant select, insert, update on public.p03_state to authenticated;
create policy p03_workspace_owner on public.p03_state for all to authenticated
  using (user_id = (select auth.uid()) and not coalesce((select auth.jwt()->>'is_anonymous')::boolean, false))
  with check (user_id = (select auth.uid()) and not coalesce((select auth.jwt()->>'is_anonymous')::boolean, false));
