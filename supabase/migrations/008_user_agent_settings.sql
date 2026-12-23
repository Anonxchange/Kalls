-- 008_user_agent_settings.sql
-- Stores per-user AI voice agents, agent safety settings, outbound campaigns,
-- business verification details, and support tickets server-side in Supabase
-- with strict Row-Level Security so each user's settings never affect another user.

create table if not exists public.user_agent_settings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  agents jsonb not null default '[]'::jsonb,
  agent_safety jsonb not null default '{}'::jsonb,
  campaigns jsonb not null default '[]'::jsonb,
  business_verification jsonb not null default '{}'::jsonb,
  support_tickets jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

create index if not exists idx_user_agent_settings_ws_user
  on public.user_agent_settings(workspace_id, user_id);

create index if not exists idx_user_agent_settings_user
  on public.user_agent_settings(user_id);

alter table public.user_agent_settings enable row level security;

drop policy if exists "user_agent_settings_own_select" on public.user_agent_settings;
create policy "user_agent_settings_own_select" on public.user_agent_settings
  for select to authenticated
  using (
    public.is_active_member(workspace_id)
    and user_id = auth.uid()
  );

drop policy if exists "user_agent_settings_own_insert" on public.user_agent_settings;
create policy "user_agent_settings_own_insert" on public.user_agent_settings
  for insert to authenticated
  with check (
    public.is_active_member(workspace_id)
    and user_id = auth.uid()
  );

drop policy if exists "user_agent_settings_own_update" on public.user_agent_settings;
create policy "user_agent_settings_own_update" on public.user_agent_settings
  for update to authenticated
  using (
    public.is_active_member(workspace_id)
    and user_id = auth.uid()
  )
  with check (
    public.is_active_member(workspace_id)
    and user_id = auth.uid()
  );

drop policy if exists "user_agent_settings_own_delete" on public.user_agent_settings;
create policy "user_agent_settings_own_delete" on public.user_agent_settings
  for delete to authenticated
  using (
    public.is_active_member(workspace_id)
    and user_id = auth.uid()
  );

do $$
begin
  alter publication supabase_realtime add table public.user_agent_settings;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
