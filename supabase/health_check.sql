-- =====================================================================
-- PRODUCTION HEALTH CHECK  (read-only: changes nothing)
-- Paste into the Supabase SQL Editor and run. Every row should say PASS.
--   FAIL = fix before going live      WARN = review, may be fine
-- =====================================================================
with checks as (

  select 1 as ord, 'Row Level Security is ON for every table' as check_name,
         case when count(*) = 0 then 'PASS' else 'FAIL' end as status,
         coalesce(string_agg(c.relname, ', '), 'all tables protected') as detail
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity

  union all
  select 2, 'Visitors who are not signed in have NO table or view access',
         case when count(*) = 0 then 'PASS' else 'FAIL' end,
         coalesce(string_agg(distinct table_name, ', '), 'none')
  from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'

  union all
  select 3, 'Visitors who are not signed in cannot run any function',
         case when count(*) = 0 then 'PASS' else 'FAIL' end,
         coalesce(string_agg(distinct p.proname, ', '), 'none')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')

  union all
  select 4, 'Visitors who are not signed in cannot use any sequence',
         case when count(*) = 0 then 'PASS' else 'FAIL' end,
         coalesce(string_agg(c.relname, ', '), 'none')
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'S'
    and case when c.relkind = 'S' then has_sequence_privilege('anon', c.oid, 'usage') else false end

  union all
  select 5, 'Signed-in users cannot call internal-only functions',
         case when count(*) = 0 then 'PASS' else 'FAIL' end,
         coalesce(string_agg(distinct p.proname, ', '), 'none')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in ('write_log', 'log_row_hash', 'chain_activity_log', 'validate_setting', 'handle_new_user', 'audit_row_change', 'assign_codes', 'log_initial_stock', 'forbid_change')
    and has_function_privilege('authenticated', p.oid, 'execute')

  union all
  select 6, 'Tamper protection triggers are installed',
         case when count(*) = 5 then 'PASS' else 'FAIL' end,
         count(*) || ' of 5 present'
  from pg_trigger where tgname in ('trg_logs_immutable', 'trg_movements_immutable', 'trg_items_immutable', 'trg_txn_guard', 'trg_reviews_immutable') and not tgisinternal

  union all
  select 7, 'At least one active Super Admin exists',
         case when count(*) >= 1 then 'PASS' else 'FAIL' end, count(*) || ' active Super Admin(s)'
  from public.user_roles ur join public.profiles p on p.id = ur.user_id where ur.role = 'super_admin' and p.is_active

  union all
  select 8, 'Not too many Super Admins',
         case when count(*) <= 3 then 'PASS' else 'WARN' end, count(*) || ' Super Admin account(s); keep this number small'
  from public.user_roles where role = 'super_admin'

  union all
  select 9, 'Every Super Admin has two-factor authentication',
         case when count(*) = 0 then 'PASS' else 'WARN' end,
         coalesce(string_agg(p.email, ', '), 'all Super Admins use 2FA')
  from public.user_roles ur join public.profiles p on p.id = ur.user_id
  where ur.role = 'super_admin' and p.is_active
    and not exists (select 1 from auth.mfa_factors f where f.user_id = p.id and f.status = 'verified')

  union all
  select 10, 'Audit log chain is intact (no entry altered)',
         case when count(*) = 0 then 'PASS' else 'FAIL' end,
         case when count(*) = 0 then 'every entry matches its fingerprint' else 'first bad entry #' || min(seq) end
  from (select seq, row_hash, prev_hash, public.log_row_hash(l, l.prev_hash) as calc, lag(row_hash) over (order by seq) as expected_prev
        from public.activity_logs l) x
  where row_hash <> calc or prev_hash is distinct from expected_prev

  union all
  select 11, 'Storage buckets for photos and logo exist with size limits',
         case when count(*) = 2 then 'PASS' else 'FAIL' end, count(*) || ' of 2 buckets configured'
  from storage.buckets where id in ('avatars', 'branding') and file_size_limit is not null

  union all
  select 12, 'No demo / sample data in this database',
         case when count(*) = 0 then 'PASS' else 'WARN' end,
         case when count(*) = 0 then 'clean' else 'seed.sql sample data was loaded; remove it before real use' end
  from public.activity_logs where action = 'Loaded sample data'

  union all
  select 13, 'Settings validation is active',
         case when count(*) = 1 then 'PASS' else 'FAIL' end, case when count(*) = 1 then 'trigger present' else 'trigger missing' end
  from pg_trigger where tgname = 'trg_settings_validate' and not tgisinternal
)
select status, check_name, detail from checks
order by case status when 'FAIL' then 0 when 'WARN' then 1 else 2 end, ord;
