-- =====================================================================
-- Migration 9 (Stage 5): staff assignment, customer + transaction KPIs, customer organizations
-- =====================================================================

-- assign_staff: change someone's role and organization in ONE step (all or nothing).
-- Only Org Manager / Staff can be assigned here. Super Admin is never granted from the app.
create or replace function public.assign_staff(p_user uuid, p_role public.app_role, p_org uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_current public.app_role;
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_role = 'super_admin' then raise exception 'Super Admin cannot be assigned from the app'; end if;
  if p_user = auth.uid() then raise exception 'You cannot change your own role or organization'; end if;
  select role into v_current from public.user_roles where user_id = p_user;
  if v_current is null then raise exception 'User not found'; end if;
  if v_current = 'super_admin' then raise exception 'A Super Admin account cannot be changed here'; end if;
  if p_org is not null and not exists (select 1 from public.organizations where id = p_org and is_active) then
    raise exception 'Organization not found or inactive';
  end if;
  update public.profiles   set organization_id = p_org where id = p_user;
  update public.user_roles set role = p_role           where user_id = p_user;
end $$;

-- customer_kpis: numbers for the Customers screen cards
create or replace function public.customer_kpis()
returns jsonb language plpgsql stable as $$
declare v jsonb;
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  select jsonb_build_object(
    'total',        (select count(*) from public.customers),
    'new_30d',      (select count(*) from public.customers where created_at >= now() - interval '30 days'),
    'active_30d',   (select count(distinct customer_id) from public.transactions where status = 'completed' and customer_id is not null and occurred_at >= now() - interval '30 days'),
    'vip',          (select count(*) from public.customers where status = 'vip'),
    'avg_lifetime', (select coalesce(round(avg(s.spent), 2), 0) from (
                       select sum(total) as spent from public.transactions where status = 'completed' and customer_id is not null group by customer_id) s)
  ) into v;
  return v;
end $$;

-- transaction_kpis: counts and amounts per status for a date range (+ optional organization)
create or replace function public.transaction_kpis(p_from date default current_date - 29, p_to date default current_date, p_org uuid default null)
returns jsonb language plpgsql stable as $$
declare v jsonb;
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  select jsonb_build_object(
    'total_count',      count(*),
    'total_amount',     coalesce(sum(total), 0),
    'completed_count',  count(*) filter (where status = 'completed'),
    'completed_amount', coalesce(sum(total) filter (where status = 'completed'), 0),
    'pending_count',    count(*) filter (where status = 'pending'),
    'pending_amount',   coalesce(sum(total) filter (where status = 'pending'), 0),
    'refunded_count',   count(*) filter (where status in ('refunded', 'cancelled')),
    'refunded_amount',  coalesce(sum(total) filter (where status in ('refunded', 'cancelled')), 0)
  ) into v
  from public.transactions
  where occurred_at >= p_from and occurred_at < p_to + 1 and (p_org is null or organization_id = p_org);
  return v;
end $$;

-- v_customers: add which organizations each customer has bought from (columns are only appended)
create or replace view public.v_customers with (security_invoker = true) as
select c.*,
       coalesce(s.purchases, 0)    as purchases,
       coalesce(s.total_spent, 0)  as total_spent,
       s.last_txn_at,
       lt.total                    as last_txn_total,
       coalesce(o.org_ids, '{}')   as org_ids,
       coalesce(o.org_names, '{}') as org_names
from public.customers c
left join (
  select customer_id,
         count(*) filter (where status = 'completed')                    as purchases,
         coalesce(sum(total) filter (where status = 'completed'), 0)     as total_spent,
         max(occurred_at)                                                as last_txn_at
  from public.transactions where customer_id is not null group by customer_id
) s on s.customer_id = c.id
left join lateral (
  select t.total from public.transactions t where t.customer_id = c.id order by t.occurred_at desc limit 1
) lt on true
left join lateral (
  select array_agg(distinct t.organization_id) as org_ids, array_agg(distinct og.name order by og.name) as org_names
  from public.transactions t join public.organizations og on og.id = t.organization_id where t.customer_id = c.id
) o on true;

revoke all on public.v_customers from anon;
revoke execute on function public.assign_staff(uuid, public.app_role, uuid), public.customer_kpis(),
  public.transaction_kpis(date, date, uuid) from public, anon;
grant execute on function public.assign_staff(uuid, public.app_role, uuid), public.customer_kpis(),
  public.transaction_kpis(date, date, uuid) to authenticated;
