-- =====================================================================
-- Migration 10 (Stage 6): extra report functions for the Dashboard and Reports screens
-- =====================================================================

-- "New this period" counts for the dashboard badges
create or replace function public.dashboard_extras(p_org uuid default null, p_from date default current_date - 29, p_to date default current_date)
returns jsonb language plpgsql stable as $$
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  return jsonb_build_object(
    'new_products',  (select count(*) from public.products where created_at >= p_from and created_at < p_to + 1 and (p_org is null or organization_id = p_org)),
    'new_staff',     (select count(*) from public.profiles where created_at >= p_from and created_at < p_to + 1 and (p_org is null or organization_id = p_org)),
    'new_customers', (select count(*) from public.customers c where c.created_at >= p_from and c.created_at < p_to + 1
                        and (p_org is null or exists (select 1 from public.transactions t where t.customer_id = c.id and t.organization_id = p_org)))
  );
end $$;

-- Transactions per hour for one local day. The browser passes its own time zone so "8a" means 8am for the viewer.
create or replace function public.activity_by_hour(p_day date default current_date, p_tz text default 'UTC', p_org uuid default null)
returns table (hour int, txn_count bigint, net_sales numeric)
language plpgsql stable as $$
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if not exists (select 1 from pg_timezone_names where name = p_tz) then raise exception 'Unknown time zone'; end if;
  return query
  select h.hr,
         count(t.id),
         coalesce(sum(t.total) filter (where t.status = 'completed'), 0)::numeric
  from generate_series(0, 23) as h(hr)
  left join public.transactions t
         on (t.occurred_at at time zone p_tz) >= p_day::timestamp + make_interval(hours => h.hr)
        and (t.occurred_at at time zone p_tz) <  p_day::timestamp + make_interval(hours => h.hr + 1)
        and (p_org is null or t.organization_id = p_org)
  group by h.hr order by h.hr;
end $$;

-- Net sales by payment method (completed sales only)
create or replace function public.payment_breakdown(p_from date default current_date - 29, p_to date default current_date, p_org uuid default null)
returns table (payment_method text, txn_count bigint, net_sales numeric)
language plpgsql stable as $$
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  return query
  select t.payment_method, count(*), coalesce(sum(t.total), 0)::numeric
  from public.transactions t
  where t.status = 'completed' and t.occurred_at >= p_from and t.occurred_at < p_to + 1 and (p_org is null or t.organization_id = p_org)
  group by t.payment_method order by 3 desc;
end $$;

-- Stock summary per category (active products)
create or replace function public.stock_by_category(p_org uuid default null)
returns table (organization_name text, category_name text, product_count bigint, units bigint, low_stock_products bigint, out_of_stock_products bigint)
language plpgsql stable as $$
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  return query
  select o.name, coalesce(c.name, 'Uncategorized'), count(p.id), coalesce(sum(p.stock_quantity), 0)::bigint,
         count(p.id) filter (where p.stock_quantity > 0 and p.stock_quantity <= p.reorder_threshold),
         count(p.id) filter (where p.stock_quantity = 0)
  from public.products p
  join public.organizations o on o.id = p.organization_id
  left join public.categories c on c.id = p.category_id
  where p.is_active and (p_org is null or p.organization_id = p_org)
  group by o.name, coalesce(c.name, 'Uncategorized')
  order by o.name, 2;
end $$;

revoke execute on function public.dashboard_extras(uuid, date, date), public.activity_by_hour(date, text, uuid),
  public.payment_breakdown(date, date, uuid), public.stock_by_category(uuid) from public, anon;
grant execute on function public.dashboard_extras(uuid, date, date), public.activity_by_hour(date, text, uuid),
  public.payment_breakdown(date, date, uuid), public.stock_by_category(uuid) to authenticated;
