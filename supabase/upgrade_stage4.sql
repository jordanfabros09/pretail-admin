-- =====================================================================
-- Migration 8 (Stage 4): CSV product import and per-organization customers
-- =====================================================================

-- import_products: add many products at once. ALL rows are saved or NONE (one bad row cancels the import).
-- p_rows example: [{"sku":"EL-1","name":"Thing","category":"Gaming","price":9.99,"stock":5,"threshold":2,"description":"…"}]
create or replace function public.import_products(p_org uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb; i int := 0; v_cat uuid; v_catname text; v_sku text; v_new_cats int := 0; v_count int := 0;
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if not exists (select 1 from public.organizations where id = p_org and is_active) then
    raise exception 'Organization not found or inactive';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'There are no rows to import';
  end if;
  if jsonb_array_length(p_rows) > 1000 then raise exception 'Import at most 1000 rows at a time'; end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    i := i + 1;
    v_sku := btrim(coalesce(r ->> 'sku', ''));
    begin
      v_cat := null;
      v_catname := nullif(btrim(coalesce(r ->> 'category', '')), '');
      if v_catname is not null then
        select id into v_cat from public.categories where organization_id = p_org and lower(name) = lower(v_catname);
        if v_cat is null then
          insert into public.categories (organization_id, name) values (p_org, v_catname) returning id into v_cat;
          v_new_cats := v_new_cats + 1;
        end if;
      end if;
      insert into public.products (sku, name, description, organization_id, category_id, price, stock_quantity, reorder_threshold)
      values (v_sku, btrim(coalesce(r ->> 'name', '')), nullif(btrim(coalesce(r ->> 'description', '')), ''), p_org, v_cat,
              (r ->> 'price')::numeric, coalesce(nullif(r ->> 'stock', '')::int, 0), coalesce(nullif(r ->> 'threshold', '')::int, 10));
      v_count := v_count + 1;
    exception
      when unique_violation then raise exception 'Row %: the SKU "%" already exists', i, v_sku;
      when others then raise exception 'Row %: %', i, sqlerrm;
    end;
  end loop;

  perform public.write_log('Imported ' || v_count || ' products from CSV', 'Products', p_org, 'products', null,
                           jsonb_build_object('rows', v_count, 'categories_created', v_new_cats));
  return jsonb_build_object('imported', v_count, 'categories_created', v_new_cats);
end $$;

-- org_customers: customers who have bought from one organization, with their spending there.
create or replace function public.org_customers(p_org uuid)
returns table (customer_id uuid, customer_code text, full_name text, email text, status text,
               purchases bigint, total_spent numeric, last_txn_at timestamptz)
language plpgsql stable as $$
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  return query
  select c.id, c.customer_code, c.full_name, c.email, c.status,
         count(t.id) filter (where t.status = 'completed'),
         coalesce(sum(t.total) filter (where t.status = 'completed'), 0)::numeric,
         max(t.occurred_at)
  from public.transactions t
  join public.customers c on c.id = t.customer_id
  where t.organization_id = p_org
  group by c.id
  order by 7 desc;
end $$;

revoke execute on function public.import_products(uuid, jsonb), public.org_customers(uuid) from public, anon;
grant  execute on function public.import_products(uuid, jsonb), public.org_customers(uuid) to authenticated;
