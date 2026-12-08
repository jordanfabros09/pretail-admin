-- =====================================================================
-- Migration 4: read-only views and report functions used by screens
-- Views use security_invoker, so Row Level Security still applies to the person asking.
-- =====================================================================

create view public.v_products with (security_invoker = true) as
select p.*,
       o.name        as organization_name,
       o.short_code  as organization_short_code,
       c.name        as category_name,
       case when p.stock_quantity = 0 then 'out_of_stock'
            when p.stock_quantity <= p.reorder_threshold then 'low_stock'
            else 'in_stock' end as stock_status,
       (select max(m.created_at) from public.inventory_movements m where m.product_id = p.id) as last_movement_at
from public.products p
join public.organizations o on o.id = p.organization_id
left join public.categories c on c.id = p.category_id;

create view public.v_staff with (security_invoker = true) as
select p.*, ur.role, o.name as organization_name
from public.profiles p
left join public.user_roles ur on ur.user_id = p.id
left join public.organizations o on o.id = p.organization_id;

create view public.v_organizations with (security_invoker = true) as
select o.*,
       m.full_name as manager_name, m.email as manager_email,
       (select count(*) from public.products p where p.organization_id = o.id and p.is_active) as product_count,
       (select count(*) from public.profiles s where s.organization_id = o.id and s.is_active)  as staff_count,
       (select coalesce(sum(p.stock_quantity), 0) from public.products p where p.organization_id = o.id and p.is_active) as inventory_units
from public.organizations o
left join public.profiles m on m.id = o.manager_id;

create view public.v_customers with (security_invoker = true) as
select c.*,
       coalesce(s.purchases, 0)    as purchases,
       coalesce(s.total_spent, 0)  as total_spent,
       s.last_txn_at,
       lt.total                    as last_txn_total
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
) lt on true;

create view public.v_transactions with (security_invoker = true) as
select t.*,
       o.name        as organization_name,
       c.full_name   as customer_name,
       c.customer_code,
       p.full_name   as staff_name,
       p.staff_code,
       (select count(*) from public.transaction_items i where i.transaction_id = t.id) as item_count,
       (select i.product_name from public.transaction_items i where i.transaction_id = t.id
         order by i.line_total desc, i.product_name limit 1) as first_product
from public.transactions t
join public.organizations o on o.id = t.organization_id
left join public.customers c on c.id = t.customer_id
left join public.profiles  p on p.id = t.staff_id;

-- ---------- Report functions ----------
-- "Net sales" = total of COMPLETED transactions. Pass p_org = null for all organizations.

create or replace function public.dashboard_summary(
  p_org uuid default null, p_from date default current_date - 29, p_to date default current_date
) returns jsonb language plpgsql stable as $$
declare
  v_len int := (p_to - p_from) + 1;
  v_pf date := p_from - v_len;                       -- previous period of equal length
  v_res jsonb;
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  select jsonb_build_object(
    'organizations',        (select count(*) from public.organizations where p_org is null or id = p_org),
    'active_organizations', (select count(*) from public.organizations where is_active and (p_org is null or id = p_org)),
    'products',             (select count(*) from public.products where is_active and (p_org is null or organization_id = p_org)),
    'staff',                (select count(*) from public.profiles where is_active and (p_org is null or organization_id = p_org)),
    'customers',            (select count(distinct t.customer_id) from public.transactions t where p_org is not null and t.organization_id = p_org and t.customer_id is not null)
                            + case when p_org is null then (select count(*) from public.customers) else 0 end,
    'transactions',         (select count(*) from public.transactions where occurred_at >= p_from and occurred_at < p_to + 1 and (p_org is null or organization_id = p_org)),
    'transactions_prev',    (select count(*) from public.transactions where occurred_at >= v_pf and occurred_at < p_from and (p_org is null or organization_id = p_org)),
    'net_sales',            (select coalesce(sum(total), 0) from public.transactions where status = 'completed' and occurred_at >= p_from and occurred_at < p_to + 1 and (p_org is null or organization_id = p_org)),
    'net_sales_prev',       (select coalesce(sum(total), 0) from public.transactions where status = 'completed' and occurred_at >= v_pf and occurred_at < p_from and (p_org is null or organization_id = p_org)),
    'inventory_units',      (select coalesce(sum(stock_quantity), 0) from public.products where is_active and (p_org is null or organization_id = p_org)),
    'healthy_units',        (select coalesce(sum(stock_quantity), 0) from public.products where is_active and stock_quantity > reorder_threshold and (p_org is null or organization_id = p_org)),
    'low_stock_products',   (select count(*) from public.products where is_active and stock_quantity > 0 and stock_quantity <= reorder_threshold and (p_org is null or organization_id = p_org)),
    'low_stock_units',      (select coalesce(sum(stock_quantity), 0) from public.products where is_active and stock_quantity > 0 and stock_quantity <= reorder_threshold and (p_org is null or organization_id = p_org)),
    'out_of_stock_products',(select count(*) from public.products where is_active and stock_quantity = 0 and (p_org is null or organization_id = p_org))
  ) into v_res;
  return v_res;
end $$;

create or replace function public.monthly_sales(p_org uuid default null, p_months int default 8)
returns table (month date, net_sales numeric, txn_count bigint)
language plpgsql stable as $$
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  return query
  select m::date,
         coalesce(sum(t.total) filter (where t.status = 'completed'), 0)::numeric,
         count(t.id)
  from generate_series(date_trunc('month', current_date) - ((p_months - 1) || ' months')::interval,
                       date_trunc('month', current_date), interval '1 month') m
  left join public.transactions t
         on t.occurred_at >= m and t.occurred_at < m + interval '1 month'
        and (p_org is null or t.organization_id = p_org)
  group by m order by m;
end $$;

create or replace function public.sales_by_organization(p_from date default current_date - 29, p_to date default current_date)
returns table (organization_id uuid, organization_name text, net_sales numeric, txn_count bigint,
               product_count bigint, staff_count bigint, inventory_units bigint, customer_count bigint)
language plpgsql stable as $$
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  return query
  select o.id, o.name,
    coalesce((select sum(t.total) from public.transactions t where t.organization_id = o.id and t.status = 'completed'
              and t.occurred_at >= p_from and t.occurred_at < p_to + 1), 0)::numeric,
    (select count(*) from public.transactions t where t.organization_id = o.id and t.occurred_at >= p_from and t.occurred_at < p_to + 1),
    (select count(*) from public.products p where p.organization_id = o.id and p.is_active),
    (select count(*) from public.profiles s where s.organization_id = o.id and s.is_active),
    (select coalesce(sum(p.stock_quantity), 0)::bigint from public.products p where p.organization_id = o.id and p.is_active),
    (select count(distinct t.customer_id) from public.transactions t where t.organization_id = o.id and t.customer_id is not null)
  from public.organizations o order by o.name;
end $$;

create or replace function public.hourly_transactions(p_day date default current_date, p_org uuid default null)
returns table (hour int, txn_count bigint, net_sales numeric)
language plpgsql stable as $$
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  return query
  select h, count(t.id), coalesce(sum(t.total) filter (where t.status = 'completed'), 0)::numeric
  from generate_series(0, 23) h
  left join public.transactions t
         on t.occurred_at >= p_day + make_interval(hours => h) and t.occurred_at < p_day + make_interval(hours => h + 1)
        and (p_org is null or t.organization_id = p_org)
  group by h order by h;
end $$;

create or replace function public.top_products(
  p_from date default current_date - 29, p_to date default current_date, p_org uuid default null, p_limit int default 5
) returns table (product_id uuid, product_name text, organization_name text, units_sold bigint, revenue numeric)
language plpgsql stable as $$
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  return query
  select i.product_id, max(i.product_name), max(o.name), sum(i.quantity)::bigint, sum(i.line_total)::numeric
  from public.transaction_items i
  join public.transactions t on t.id = i.transaction_id and t.status = 'completed'
       and t.occurred_at >= p_from and t.occurred_at < p_to + 1
  join public.organizations o on o.id = t.organization_id
  where p_org is null or t.organization_id = p_org
  group by i.product_id
  order by sum(i.line_total) desc
  limit greatest(p_limit, 1);
end $$;

create or replace function public.inventory_by_organization()
returns table (organization_id uuid, organization_name text, total_units bigint, product_count bigint,
               low_stock_products bigint, out_of_stock_products bigint, healthy_pct numeric)
language plpgsql stable as $$
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  return query
  select o.id, o.name,
         coalesce(sum(p.stock_quantity), 0)::bigint,
         count(p.id),
         count(p.id) filter (where p.stock_quantity > 0 and p.stock_quantity <= p.reorder_threshold),
         count(p.id) filter (where p.stock_quantity = 0),
         case when coalesce(sum(p.stock_quantity), 0) = 0 then 0
              else round(100.0 * coalesce(sum(p.stock_quantity) filter (where p.stock_quantity > p.reorder_threshold), 0) / sum(p.stock_quantity), 1) end
  from public.organizations o
  left join public.products p on p.organization_id = o.id and p.is_active
  group by o.id, o.name order by o.name;
end $$;

grant select on public.v_products, public.v_staff, public.v_organizations, public.v_customers, public.v_transactions to authenticated;
grant execute on function public.dashboard_summary(uuid, date, date)               to authenticated;
grant execute on function public.monthly_sales(uuid, int)                          to authenticated;
grant execute on function public.sales_by_organization(date, date)                 to authenticated;
grant execute on function public.hourly_transactions(date, uuid)                   to authenticated;
grant execute on function public.top_products(date, date, uuid, int)               to authenticated;
grant execute on function public.inventory_by_organization()                       to authenticated;

-- Lock the new objects away from visitors who are not signed in.
revoke all on public.v_products, public.v_staff, public.v_organizations, public.v_customers, public.v_transactions from anon;
revoke execute on function public.dashboard_summary(uuid, date, date), public.monthly_sales(uuid, int),
  public.sales_by_organization(date, date), public.hourly_transactions(date, uuid),
  public.top_products(date, date, uuid, int), public.inventory_by_organization() from public, anon;
