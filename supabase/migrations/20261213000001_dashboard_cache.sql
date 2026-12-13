-- Persistent cache for the Super Admin dashboard only.
-- Run this in the CENTRAL SUPER ADMIN Supabase project, never in the tenant projects.
-- Tenant data remains read-only; this table stores aggregated dashboard responses only.

create table if not exists public.super_admin_dashboard_cache (
  cache_key text primary key,
  payload jsonb not null,
  refreshed_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists super_admin_dashboard_cache_refreshed_at_idx
  on public.super_admin_dashboard_cache (refreshed_at desc);

alter table public.super_admin_dashboard_cache enable row level security;

-- Browser roles must not read or write the shared cache directly.
revoke all on table public.super_admin_dashboard_cache from anon, authenticated;
grant all on table public.super_admin_dashboard_cache to service_role;
