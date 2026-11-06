-- =====================================================================
-- Security & integrity tests. Safe to run any time: everything is rolled back at the end.
-- Run in the Supabase SQL Editor. Every line should print PASS; any failure stops with an error.
-- =====================================================================
begin;

create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_admin() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true); end $$;

-- must FAIL (raise an error)
create function pg_temp.blocked(label text, sql text) returns void language plpgsql as $$
begin
  begin execute sql;
  exception when others then raise notice 'PASS  %  (blocked: %)', label, left(sqlerrm, 70); return; end;
  raise exception 'FAIL  %  (this should have been blocked)', label;
end $$;
-- must affect exactly n rows (RLS hides rows silently instead of raising an error)
create function pg_temp.rows(label text, sql text, expected int) returns void language plpgsql as $$
declare n int;
begin
  execute sql; get diagnostics n = row_count;
  if n <> expected then raise exception 'FAIL  %  (expected % rows, got %)', label, expected, n; end if;
  raise notice 'PASS  %', label;
end $$;

do $$
declare
  sa uuid := '00000000-0000-0000-0000-0000000000a1';
  st uuid := '00000000-0000-0000-0000-0000000000b2';
  org uuid; prod uuid; cust uuid; txn public.transactions; mv public.inventory_movements;
  stock int; n int; price numeric; lid uuid; vres jsonb;
begin
  -- ----- setup (as admin) -----
  insert into auth.users (id, email) values (sa, 'test-admin@example.test'), (st, 'test-staff@example.test');
  update public.user_roles set role = 'super_admin' where user_id = sa;
  select id into org from public.organizations where short_code = 'EL';
  insert into public.products (sku, name, organization_id, price, stock_quantity, reorder_threshold)
    values ('TEST-001', 'Test Product', org, 100.00, 10, 3) returning id into prod;
  insert into public.customers (full_name) values ('Test Customer') returning id into cust;

  -- ----- visitors who are not signed in -----
  perform pg_temp.blocked('anon cannot read organizations', 'set local role anon; select * from public.organizations');
  perform pg_temp.as_admin();

  -- ----- a normal (staff) user -----
  perform pg_temp.as_user(st);
  perform pg_temp.rows('staff sees 0 products',      'select 1 from public.products', 0);
  perform pg_temp.rows('staff sees 0 transactions',  'select 1 from public.transactions', 0);
  perform pg_temp.rows('staff sees 0 activity logs', 'select 1 from public.activity_logs', 0);
  perform pg_temp.rows('staff sees own profile only','select 1 from public.profiles', 1);
  perform pg_temp.rows('staff sees own role only',   'select 1 from public.user_roles', 1);
  perform pg_temp.blocked('staff cannot add products', format('insert into public.products (sku,name,organization_id,price) values (''X-1'',''Hack'',%L,1)', org));
  perform pg_temp.rows('staff cannot edit organizations', 'update public.organizations set name = name || ''!''', 0);
  perform pg_temp.rows('staff cannot grant self super_admin (update)', format('update public.user_roles set role = ''super_admin'' where user_id = %L', st), 0);
  perform pg_temp.blocked('staff cannot grant self super_admin (insert)', format('insert into public.user_roles (user_id, role) values (%L, ''super_admin'')', gen_random_uuid()));
  perform pg_temp.blocked('staff cannot move self to another org', format('update public.profiles set organization_id = %L where id = %L', org, st));
  perform pg_temp.blocked('staff cannot reactivate/deactivate self', format('update public.profiles set is_active = false where id = %L', st));
  perform pg_temp.blocked('staff cannot call adjust_stock', format('select public.adjust_stock(%L, ''restock'', 5, ''hack attempt'')', prod));
  perform pg_temp.blocked('staff cannot call record_sale', format('select public.record_sale(%L, null, ''[]''::jsonb, ''cash'')', org));
  perform pg_temp.blocked('staff cannot call dashboard_summary', 'select public.dashboard_summary()');
  perform pg_temp.blocked('staff cannot write logs', 'select public.log_activity(''fake'', ''Products'')');
  perform pg_temp.blocked('staff cannot insert logs directly', 'insert into public.activity_logs (action, module) values (''fake'', ''Products'')');
  perform pg_temp.blocked('staff cannot call internal write_log', 'select public.write_log(''fake'', ''Products'')');
  perform pg_temp.as_admin();

  -- ----- Super Admin -----
  perform pg_temp.as_user(sa);
  perform pg_temp.rows('admin sees the product', format('select 1 from public.products where id = %L', prod), 1);
  perform pg_temp.blocked('stock cannot be edited directly', format('update public.products set stock_quantity = 999 where id = %L', prod));

  mv := public.adjust_stock(prod, 'restock', 5, 'Test delivery PO-1', 'PO-1');
  select stock_quantity into stock from public.products where id = prod;
  if stock <> 15 or mv.quantity_before <> 10 or mv.quantity_after <> 15 then raise exception 'FAIL adjust_stock math'; end if;
  raise notice 'PASS  adjust_stock adds stock and records history';
  perform pg_temp.blocked('stock cannot go below zero', format('select public.adjust_stock(%L, ''damage'', 999, ''too many'')', prod));
  perform pg_temp.blocked('a reason is required', format('select public.adjust_stock(%L, ''restock'', 1, '''')', prod));

  -- sale: price comes from the database, stock drops, totals add up
  txn := public.record_sale(org, cust, jsonb_build_array(jsonb_build_object('product_id', prod, 'quantity', 2, 'unit_price', 0.01)),
                            'visa', 'Visa ending 4012', 20);
  select stock_quantity into stock from public.products where id = prod;
  if stock <> 13 then raise exception 'FAIL sale did not reduce stock (got %)', stock; end if;
  if txn.subtotal <> 200 or txn.total <> 180 then raise exception 'FAIL sale totals % / %', txn.subtotal, txn.total; end if;
  raise notice 'PASS  record_sale ignores browser prices (total %), reduces stock to %', txn.total, stock;

  perform pg_temp.blocked('overselling is rejected', format('select public.record_sale(%L, null, ''[{"product_id":"%s","quantity":500}]''::jsonb, ''cash'')', org, prod));
  select stock_quantity into stock from public.products where id = prod;
  if stock <> 13 then raise exception 'FAIL failed sale changed stock'; end if;
  raise notice 'PASS  a failed sale leaves stock untouched';

  perform pg_temp.blocked('transaction totals cannot be edited', format('update public.transactions set total = 1 where id = %L', txn.id));
  perform pg_temp.blocked('transactions cannot be deleted',      format('delete from public.transactions where id = %L', txn.id));
  perform pg_temp.blocked('transaction items cannot be edited',  format('update public.transaction_items set quantity = 9 where transaction_id = %L', txn.id));
  perform pg_temp.blocked('stock history cannot be edited',      'update public.inventory_movements set reason = ''x''');
  perform pg_temp.blocked('stock history cannot be deleted',     'delete from public.inventory_movements');
  perform pg_temp.blocked('audit log cannot be edited',          'update public.activity_logs set action = ''x''');
  perform pg_temp.blocked('audit log cannot be deleted',         'delete from public.activity_logs');

  txn := public.set_transaction_status(txn.id, 'refunded');
  select stock_quantity into stock from public.products where id = prod;
  if txn.status <> 'refunded' or stock <> 15 then raise exception 'FAIL refund (status %, stock %)', txn.status, stock; end if;
  raise notice 'PASS  refund updates status and returns stock';
  perform pg_temp.blocked('a refunded sale cannot change again', format('select public.set_transaction_status(%L, ''completed'')', txn.id));

  perform pg_temp.blocked('last Super Admin cannot lose the role', format('update public.user_roles set role = ''staff'' where user_id = %L', sa));
  perform pg_temp.blocked('Super Admin cannot deactivate self',    format('update public.profiles set is_active = false where id = %L', sa));

  -- Super Admin may promote someone else
  perform pg_temp.rows('admin can assign roles', format('update public.user_roles set role = ''org_manager'' where user_id = %L', st), 1);

  select count(*) into n from public.activity_logs where actor_id = sa;
  if n < 3 then raise exception 'FAIL audit trail has only % rows for the admin', n; end if;
  raise notice 'PASS  audit trail recorded % admin actions', n;

  -- ----- CSV import and organization customers -----
  perform pg_temp.as_user(st);
  perform pg_temp.blocked('staff cannot import products', format('select public.import_products(%L, ''[{"sku":"S1","name":"Nope","price":1}]''::jsonb)', org));
  perform pg_temp.blocked('staff cannot list organization customers', format('select * from public.org_customers(%L)', org));
  perform pg_temp.as_user(sa);
  perform pg_temp.blocked('a bad CSV row cancels the whole import', format('select public.import_products(%L, ''[{"sku":"IMP-1","name":"Good","price":5,"category":"NewCat"},{"sku":"IMP-2","name":"Bad price","price":"abc"}]''::jsonb)', org));
  select count(*) into n from public.products where sku like 'IMP-%';
  if n <> 0 then raise exception 'FAIL partial import left % rows', n; end if;
  select count(*) into n from public.categories where name = 'NewCat';
  if n <> 0 then raise exception 'FAIL failed import left a category behind'; end if;
  raise notice 'PASS  a failed import leaves nothing behind';
  perform pg_temp.blocked('duplicate SKU in an import is rejected', format('select public.import_products(%L, ''[{"sku":"TEST-001","name":"Dup","price":5}]''::jsonb)', org));
  perform public.import_products(org, '[{"sku":"IMP-1","name":"Imported A","price":5.5,"stock":7,"threshold":3,"category":"Imported"},{"sku":"IMP-2","name":"Imported B","price":9}]'::jsonb);
  select count(*) into n from public.products where sku like 'IMP-%';
  if n <> 2 then raise exception 'FAIL import saved % rows', n; end if;
  select count(*) into n from public.inventory_movements m join public.products p on p.id = m.product_id where p.sku = 'IMP-1' and m.reason = 'Initial stock';
  if n <> 1 then raise exception 'FAIL imported stock has no history'; end if;
  raise notice 'PASS  import saves products, new categories and initial-stock history';
  select count(*) into n from public.org_customers(org) where full_name = 'Test Customer';
  if n <> 1 then raise exception 'FAIL org_customers returned % rows for the test customer', n; end if;
  raise notice 'PASS  org_customers lists customers who bought from the organization';
  perform pg_temp.as_admin();

  -- ----- staff assignment, customer + transaction KPIs -----
  perform pg_temp.as_user(st);
  perform pg_temp.blocked('staff cannot call assign_staff', format('select public.assign_staff(%L, ''staff'', null)', st));
  perform pg_temp.blocked('staff cannot read KPIs', 'select public.customer_kpis()');
  perform pg_temp.as_user(sa);
  perform pg_temp.blocked('Super Admin cannot be granted from the app', format('select public.assign_staff(%L, ''super_admin'', null)', st));
  perform pg_temp.blocked('you cannot reassign yourself', format('select public.assign_staff(%L, ''staff'', null)', sa));
  perform public.assign_staff(st, 'org_manager', org);
  select count(*) into n from public.profiles p join public.user_roles r on r.user_id = p.id
    where p.id = st and p.organization_id = org and r.role = 'org_manager';
  if n <> 1 then raise exception 'FAIL assign_staff did not update both tables'; end if;
  raise notice 'PASS  assign_staff updates role and organization together';
  perform pg_temp.as_admin();
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000c3', 'test-admin2@example.test');
  update public.user_roles set role = 'super_admin' where user_id = '00000000-0000-0000-0000-0000000000c3';
  perform pg_temp.as_user(sa);
  perform pg_temp.blocked('another Super Admin account cannot be reassigned', 'select public.assign_staff(''00000000-0000-0000-0000-0000000000c3'', ''staff'', null)');
  if (public.customer_kpis() ->> 'total')::int < 1 then raise exception 'FAIL customer_kpis'; end if;
  if (public.transaction_kpis(current_date - 1, current_date, org) ->> 'total_count')::int < 1 then raise exception 'FAIL transaction_kpis'; end if;
  raise notice 'PASS  customer and transaction KPIs return data';
  select count(*) into n from public.v_customers where id = cust and array_length(org_ids, 1) >= 1;
  if n <> 1 then raise exception 'FAIL v_customers org_ids'; end if;
  raise notice 'PASS  customers know which organizations they bought from';
  perform pg_temp.as_admin();

  -- ----- Stage 6 report functions -----
  perform pg_temp.as_user(st);
  perform pg_temp.blocked('staff cannot read dashboard extras', 'select public.dashboard_extras()');
  perform pg_temp.blocked('staff cannot read activity by hour', 'select * from public.activity_by_hour()');
  perform pg_temp.blocked('staff cannot read payment breakdown', 'select * from public.payment_breakdown()');
  perform pg_temp.blocked('staff cannot read stock by category', 'select * from public.stock_by_category()');
  perform pg_temp.as_user(sa);
  if (public.dashboard_extras() ->> 'new_products')::int < 1 then raise exception 'FAIL dashboard_extras new_products'; end if;
  select coalesce(sum(txn_count), 0) into n from public.activity_by_hour(current_date, 'UTC', org);
  if n < 1 then raise exception 'FAIL activity_by_hour returned % transactions for today', n; end if;
  select count(*) into n from public.activity_by_hour(current_date, 'America/Chicago', null);
  if n <> 24 then raise exception 'FAIL activity_by_hour should return 24 hours, got %', n; end if;
  perform pg_temp.blocked('an unknown time zone is rejected', 'select * from public.activity_by_hour(current_date, ''Mars/Olympus'', null)');
  select count(*) into n from public.payment_breakdown(current_date - 1, current_date, org) where payment_method = 'visa';
  if n <> 0 then raise exception 'FAIL refunded sale counted in payment breakdown'; end if;
  select count(*) into n from public.stock_by_category(org) where category_name = 'Uncategorized' and product_count >= 1;
  if n < 1 then raise exception 'FAIL stock_by_category'; end if;
  raise notice 'PASS  dashboard extras, hourly activity (time-zone aware), payment breakdown and stock by category';
  perform pg_temp.as_admin();

  -- ----- Stage 7: audit chain, reviews, settings -----
  perform pg_temp.as_user(st);
  perform pg_temp.blocked('staff cannot verify the audit chain', 'select public.verify_audit_chain()');
  perform pg_temp.blocked('staff cannot read log KPIs', 'select public.log_kpis()');
  perform pg_temp.rows('staff sees no audit log rows through the view', 'select 1 from public.v_activity_logs', 0);
  perform pg_temp.rows('staff cannot change settings (RLS hides the rows)', 'update public.system_settings set value = ''false''::jsonb where key = ''require_2fa''', 0);
  perform pg_temp.as_user(sa);
  vres := public.verify_audit_chain();
  if (vres ->> 'ok') <> 'true' or (vres ->> 'checked')::int < 5 then raise exception 'FAIL chain should be intact: %', vres; end if;
  raise notice 'PASS  audit chain is intact (% entries checked)', vres ->> 'checked';
  select id into lid from public.v_activity_logs where needs_review order by seq desc limit 1;
  if lid is null then raise exception 'FAIL expected a warning entry that needs review (the refund)'; end if;
  if (public.verify_log_event(lid) ->> 'ok') <> 'true' then raise exception 'FAIL single event verification'; end if;
  perform public.review_log(lid, 'Checked refund with the customer');
  select count(*) into n from public.v_activity_logs where id = lid and not needs_review and reviewed_name is not null;
  if n <> 1 then raise exception 'FAIL review not recorded'; end if;
  perform pg_temp.blocked('an event can only be reviewed once', format('select public.review_log(%L)', lid));
  raise notice 'PASS  a warning can be reviewed once, and the review is recorded';
  perform pg_temp.as_user(st);
  perform pg_temp.blocked('staff cannot review events', format('select public.review_log(%L)', lid));
  perform pg_temp.as_user(sa);
  perform pg_temp.blocked('reviews cannot be edited', 'update public.audit_reviews set note = ''x''');
  perform pg_temp.blocked('reviews cannot be deleted', 'delete from public.audit_reviews');
  perform pg_temp.rows('a valid setting can be saved', 'update public.system_settings set value = ''45''::jsonb where key = ''session_timeout_minutes''', 1);
  perform pg_temp.blocked('session timeout below 5 minutes is refused', 'update public.system_settings set value = ''1''::jsonb where key = ''session_timeout_minutes''');
  perform pg_temp.blocked('a bad email is refused', 'update public.system_settings set value = ''"not-an-email"''::jsonb where key = ''support_email''');
  perform pg_temp.blocked('a bad time zone is refused', 'update public.system_settings set value = ''"Mars/Olympus"''::jsonb where key = ''timezone''');
  perform pg_temp.blocked('a text value where on/off is expected is refused', 'update public.system_settings set value = ''"yes"''::jsonb where key = ''require_2fa''');
  perform pg_temp.blocked('unknown settings cannot be invented', 'insert into public.system_settings (key, value) values (''evil_flag'', ''true''::jsonb)');
  perform pg_temp.blocked('an http (not https) logo address is refused', 'update public.system_settings set value = ''"http://x.test/a.png"''::jsonb where key = ''logo_url''');
  select count(*) into n from public.v_activity_logs where action like 'Updated setting session_timeout_minutes%';
  if n < 1 then raise exception 'FAIL setting change was not audited'; end if;
  raise notice 'PASS  settings are validated by the database and changes are audited';
  vres := public.log_kpis(current_date, 'UTC');
  if (vres ->> 'events_today')::int < 5 then raise exception 'FAIL log_kpis %', vres; end if;
  perform pg_temp.blocked('an unknown time zone is rejected by log_kpis', 'select public.log_kpis(current_date, ''Mars/Olympus'')');
  raise notice 'PASS  log KPIs';

  -- tamper test: edit a past entry behind the app's back (needs admin rights) and prove the chain notices
  perform pg_temp.as_admin();
  alter table public.activity_logs disable trigger trg_logs_immutable;
  update public.activity_logs set action = 'TAMPERED' where seq = (select min(seq) + 2 from public.activity_logs);
  alter table public.activity_logs enable trigger trg_logs_immutable;
  perform pg_temp.as_user(sa);
  vres := public.verify_audit_chain();
  if (vres ->> 'ok') <> 'false' or vres ->> 'first_bad_seq' is null then raise exception 'FAIL tampering was NOT detected: %', vres; end if;
  raise notice 'PASS  editing a past audit entry is detected (first bad entry #%)', vres ->> 'first_bad_seq';
  perform pg_temp.as_admin();

  -- ----- file storage (profile photos / logo) -----
  perform pg_temp.as_user(st);
  perform pg_temp.rows('staff can upload to own avatar folder', format('insert into storage.objects (bucket_id, name) values (''avatars'', %L)', st || '/avatar.png'), 1);
  perform pg_temp.blocked('staff cannot upload into someone else''s folder', format('insert into storage.objects (bucket_id, name) values (''avatars'', %L)', sa || '/avatar.png'));
  perform pg_temp.blocked('staff cannot upload the company logo', 'insert into storage.objects (bucket_id, name) values (''branding'', ''logo.png'')');
  perform pg_temp.as_user(sa);
  perform pg_temp.rows('Super Admin can upload the company logo', 'insert into storage.objects (bucket_id, name) values (''branding'', ''logo.png'')', 1);
  perform pg_temp.as_admin();

  -- ----- two-factor enforcement (once an authenticator app is enrolled) -----
  insert into auth.mfa_factors (user_id, status) values (sa, 'verified');
  perform set_config('request.jwt.claims', json_build_object('sub', sa, 'aal', 'aal1')::text, true);
  perform pg_temp.as_user(sa);
  perform pg_temp.rows('2FA enrolled: password-only session sees no data', format('select 1 from public.products where id = %L', prod), 0);
  perform pg_temp.blocked('2FA enrolled: password-only session cannot adjust stock', format('select public.adjust_stock(%L, ''restock'', 1, ''no 2fa'')', prod));
  perform pg_temp.as_admin();
  perform set_config('request.jwt.claims', json_build_object('sub', sa, 'aal', 'aal2')::text, true);
  perform pg_temp.as_user(sa);
  perform pg_temp.rows('2FA enrolled: session that passed 2FA sees data', format('select 1 from public.products where id = %L', prod), 1);
  perform pg_temp.as_admin();
  perform set_config('request.jwt.claims', '', true);

  perform pg_temp.as_admin();
  raise notice '---- ALL TESTS PASSED ----';
end $$;

rollback;
