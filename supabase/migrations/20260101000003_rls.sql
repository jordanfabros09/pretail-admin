-- =====================================================================
-- Migration 3: Row Level Security (RLS) and permissions
-- Rule of thumb: if a table has no policy for an action, that action is DENIED.
-- =====================================================================

alter table public.organizations       enable row level security;
alter table public.profiles            enable row level security;
alter table public.user_roles          enable row level security;
alter table public.categories          enable row level security;
alter table public.products            enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.customers           enable row level security;
alter table public.transactions        enable row level security;
alter table public.transaction_items   enable row level security;
alter table public.activity_logs       enable row level security;
alter table public.system_settings     enable row level security;

-- Visitors who are not signed in get nothing at all.
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;

-- Triggers that build readable codes (STF-0001, PRD-EL-10482 …) need the sequences.
grant usage on all sequences in schema public to authenticated;

-- Signed-in users get only the verbs we use; RLS policies then decide which rows.
revoke all on all tables in schema public from authenticated;
grant select                         on public.organizations, public.profiles, public.user_roles, public.categories,
                                        public.products, public.inventory_movements, public.customers,
                                        public.transactions, public.transaction_items, public.activity_logs,
                                        public.system_settings to authenticated;
grant insert, update on public.organizations   to authenticated;   -- no delete: deactivate instead
grant update         on public.profiles        to authenticated;   -- rows are created by the new-user trigger
grant insert, update, delete on public.user_roles to authenticated;
grant insert, update on public.categories      to authenticated;
grant insert, update on public.products        to authenticated;   -- stock changes only via adjust_stock()
grant insert, update on public.customers       to authenticated;
grant insert, update on public.system_settings to authenticated;
-- inventory_movements, transactions, transaction_items, activity_logs: read-only for everyone.
-- They are written only by the secured functions in migration 2.

-- ---------- Policies ----------
-- organizations
create policy orgs_select on public.organizations for select to authenticated using (public.is_super_admin());
create policy orgs_insert on public.organizations for insert to authenticated with check (public.is_super_admin());
create policy orgs_update on public.organizations for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

-- profiles: you can read and edit yourself; Super Admin can read and edit everyone
create policy profiles_select on public.profiles for select to authenticated using (id = auth.uid() or public.is_super_admin());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_super_admin()) with check (id = auth.uid() or public.is_super_admin());

-- user_roles: you can see your own role; only a Super Admin can grant or change roles
create policy roles_select on public.user_roles for select to authenticated using (user_id = auth.uid() or public.is_super_admin());
create policy roles_insert on public.user_roles for insert to authenticated with check (public.is_super_admin());
create policy roles_update on public.user_roles for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
create policy roles_delete on public.user_roles for delete to authenticated using (public.is_super_admin());

-- categories / products / customers / settings: Super Admin only
create policy cat_select  on public.categories for select to authenticated using (public.is_super_admin());
create policy cat_insert  on public.categories for insert to authenticated with check (public.is_super_admin());
create policy cat_update  on public.categories for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

create policy prod_select on public.products for select to authenticated using (public.is_super_admin());
create policy prod_insert on public.products for insert to authenticated with check (public.is_super_admin());
create policy prod_update on public.products for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

create policy cust_select on public.customers for select to authenticated using (public.is_super_admin());
create policy cust_insert on public.customers for insert to authenticated with check (public.is_super_admin());
create policy cust_update on public.customers for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

create policy set_select  on public.system_settings for select to authenticated using (public.is_super_admin());
create policy set_insert  on public.system_settings for insert to authenticated with check (public.is_super_admin());
create policy set_update  on public.system_settings for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

-- read-only history tables (Super Admin can read, nobody can write directly)
create policy mv_select   on public.inventory_movements for select to authenticated using (public.is_super_admin());
create policy txn_select  on public.transactions        for select to authenticated using (public.is_super_admin());
create policy item_select on public.transaction_items   for select to authenticated using (public.is_super_admin());
create policy log_select  on public.activity_logs       for select to authenticated using (public.is_super_admin());

-- ---------- Function permissions ----------
-- By default every function is callable by everyone. Lock that down, then allow only what the app needs.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.is_super_admin()   to authenticated;
grant execute on function public.is_trusted_context() to authenticated;   -- used inside guard triggers
grant execute on function public.record_login()     to authenticated;
grant execute on function public.log_activity(text, text, uuid, jsonb, text) to authenticated;
grant execute on function public.adjust_stock(uuid, public.movement_type, integer, text, text) to authenticated;
grant execute on function public.record_sale(uuid, uuid, jsonb, text, text, numeric, public.txn_status, text) to authenticated;
grant execute on function public.set_transaction_status(uuid, public.txn_status) to authenticated;
