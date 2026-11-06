-- =====================================================================
-- OPTIONAL sample data for development (staff, products, customers, ~8 months of sales)
-- Run AFTER bootstrap_super_admin.sql. Do NOT run on a real production database.
-- Demo staff accounts cannot sign in (they have no password); they only fill the screens.
-- =====================================================================
do $$
declare
  v_sa uuid;
  v_el uuid; v_cl uuid; v_fu uuid;
  v_id uuid; r record; i int;
  v_org uuid; v_cust uuid; v_n int; v_qty int; v_sub numeric(12,2); v_txn uuid;
  v_when timestamptz; v_status public.txn_status; v_method text; v_pay text; v_cust_ids uuid[]; v_ids uuid[];
  v_methods text[] := array['visa','mastercard','apple_pay','cash','bank_transfer'];
begin
  select ur.user_id into v_sa from public.user_roles ur where ur.role = 'super_admin' limit 1;
  if v_sa is null then raise exception 'Run bootstrap_super_admin.sql first.'; end if;
  if exists (select 1 from public.products) then raise notice 'Products already exist – seed skipped.'; return; end if;

  -- act as the Super Admin so the audit trail shows a real actor
  perform set_config('request.jwt.claim.sub', v_sa::text, true);

  select id into v_el from public.organizations where short_code = 'EL';
  select id into v_cl from public.organizations where short_code = 'CL';
  select id into v_fu from public.organizations where short_code = 'FU';

  -- ---------- demo staff ----------
  for r in select * from (values
      ('jordan.lee@pretail.co','Jordan Lee',v_el,'org_manager','+1 312 555 0101',true),
      ('priya.nair@pretail.co','Priya Nair',v_cl,'org_manager','+1 312 555 0102',true),
      ('marcus.chen@pretail.co','Marcus Chen',v_fu,'org_manager','+1 312 555 0103',true),
      ('nora.okafor@pretail.co','Nora Okafor',v_el,'staff','+1 312 555 0104',true),
      ('caleb.reed@pretail.co','Caleb Reed',v_el,'staff','+1 312 555 0105',true),
      ('avery.wilson@pretail.co','Avery Wilson',v_cl,'staff','+1 312 555 0106',false)
    ) t(email, name, org, role, phone, active)
  loop
    v_id := gen_random_uuid();
    insert into auth.users (id, aud, role, email, raw_user_meta_data, created_at, updated_at)
    values (v_id, 'authenticated', 'authenticated', r.email, jsonb_build_object('full_name', r.name), now(), now());
    update public.profiles   set organization_id = r.org, phone = r.phone, is_active = r.active,
                                 last_login_at = now() - (random() * interval '3 days') where id = v_id;
    update public.user_roles set role = r.role::public.app_role where user_id = v_id;
  end loop;
  update public.organizations o set manager_id = p.id
    from public.profiles p, public.user_roles ur
    where ur.user_id = p.id and ur.role = 'org_manager' and p.organization_id = o.id;

  -- ---------- categories ----------
  insert into public.categories (organization_id, name)
  select v_el, n from unnest(array['Laptops','Gaming','Phones','Audio','Appliances','Accessories','Tablets']) n
  union all select v_cl, n from unnest(array['Outerwear','Knitwear','Basics','Footwear']) n
  union all select v_fu, n from unnest(array['Living room','Dining','Storage','Lighting']) n;

  -- ---------- products (stock set at creation; an "Initial stock" history row is added automatically) ----------
  insert into public.products (sku, name, organization_id, category_id, price, stock_quantity, reorder_threshold)
  select t.sku, t.name, t.org, c.id, t.price, t.stock, t.th
  from (values
    ('EL-MBA-M4','MacBook Air M4',v_el,'Laptops',1199,84,18),
    ('EL-NSW-02','Nintendo Switch 2',v_el,'Gaming',499,0,12),
    ('EL-S26-U','Galaxy S26 Ultra',v_el,'Phones',1299,41,15),
    ('EL-SNY-XM6','Sony WH-1000XM6',v_el,'Audio',449,57,14),
    ('EL-DYS-V15','Dyson V15 Detect',v_el,'Appliances',749,4,10),
    ('EL-LGT-MX4','Logitech MX Master 4',v_el,'Accessories',119,7,14),
    ('EL-IPD-13','iPad Pro 13"',v_el,'Tablets',1299,9,16),
    ('CL-LCB-01','Linen Classic Blazer',v_cl,'Outerwear',189,36,40),
    ('CL-MKC-02','Merino Knit Cardigan',v_cl,'Knitwear',128,112,32),
    ('CL-SDJ-03','Selvedge Denim Jacket',v_cl,'Outerwear',159,58,20),
    ('CL-PCT-04','Pima Cotton Tee',v_cl,'Basics',34,240,60),
    ('CL-CLB-05','Chelsea Leather Boot',v_cl,'Footwear',210,18,24),
    ('FU-OMS-01','Oslo Modular Sofa',v_fu,'Living room',2480,12,6),
    ('FU-AOD-02','Arden Oak Dining Table',v_fu,'Dining',1680,8,10),
    ('FU-HLC-03','Halden Lounge Chair',v_fu,'Living room',640,22,8),
    ('FU-NBS-04','Nordic Bookshelf',v_fu,'Storage',420,15,6),
    ('FU-LDL-05','Linea Desk Lamp',v_fu,'Lighting',89,60,15)
  ) t(sku, name, org, cat, price, stock, th)
  join public.categories c on c.organization_id = t.org and c.name = t.cat;

  -- ---------- customers ----------
  insert into public.customers (full_name, email, phone, status, created_at)
  select n, lower(replace(n, ' ', '.')) || '@email.com', '+1 555 01' || lpad((row_number() over ())::text, 2, '0'),
         case when row_number() over () in (4, 9) then 'vip' else 'active' end,
         now() - (random() * interval '900 days')
  from unnest(array['Noah Williams','Sophia Martinez','Ethan Brown','Amara Johnson','Oliver Smith','Liam Carter',
                    'Mia Thompson','Lucas Garcia','Ava Robinson','Isabella Clark','Mason Lewis','Harper Walker']) n;
  select array_agg(id) into v_cust_ids from public.customers;

  -- ---------- ~8 months of historical sales (inserted directly so dates can be in the past) ----------
  perform setseed(0.42);
  for i in 1..260 loop
    v_org  := (array[v_el, v_el, v_el, v_cl, v_cl, v_fu])[1 + floor(random() * 6)::int];
    v_cust := v_cust_ids[1 + floor(random() * array_length(v_cust_ids, 1))::int];
    v_when := now() - (random() * interval '240 days');
    v_status := (case when random() < 0.90 then 'completed' when random() < 0.5 then 'pending' when random() < 0.5 then 'refunded' else 'cancelled' end)::public.txn_status;
    if v_when > now() - interval '12 hours' then v_status := 'completed'; end if;
    v_method := v_methods[1 + floor(random() * 5)::int];
    v_pay := case v_method when 'visa' then 'Visa ending ' || lpad(floor(random() * 9999)::int::text, 4, '0')
                           when 'mastercard' then 'Mastercard ending ' || lpad(floor(random() * 9999)::int::text, 4, '0')
                           when 'apple_pay' then 'Apple Pay' when 'cash' then 'Cash' else 'Bank transfer' end;
    -- pick 1-2 products of this organization, the same quantity for each line
    v_n := 1 + floor(random() * 2)::int;
    v_qty := 1 + floor(random() * 2)::int;
    select array_agg(id) into v_ids
      from (select id from public.products where organization_id = v_org order by random() limit v_n) s;
    select v_qty * sum(price) into v_sub from public.products where id = any(v_ids);
    v_txn := gen_random_uuid();
    insert into public.transactions (id, organization_id, customer_id, staff_id, status, payment_method, payment_reference,
                                     subtotal, discount, total, occurred_at, created_at)
    values (v_txn, v_org, v_cust, v_sa, v_status, v_method, v_pay, v_sub, 0, v_sub, v_when, v_when);
    insert into public.transaction_items (transaction_id, product_id, product_name, sku, quantity, unit_price, line_total)
    select v_txn, p.id, p.name, p.sku, v_qty, p.price, p.price * v_qty from public.products p where p.id = any(v_ids);
  end loop;

  perform public.write_log('Loaded sample data', 'System Settings', null, null, null, '{"source":"seed.sql"}'::jsonb);
  raise notice 'Sample data loaded.';
end $$;
