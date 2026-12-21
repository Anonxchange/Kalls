-- Stores public Relaytone homepage demo requests securely (service-role write only).
create table if not exists public.demo_requests (
  id uuid primary key,
  name text not null,
  email text not null,
  business text not null,
  source text not null default 'homepage',
  created_at timestamptz not null default now()
);

alter table public.demo_requests enable row level security;
