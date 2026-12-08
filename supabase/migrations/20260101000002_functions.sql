-- =====================================================================
-- Migration 2: helper functions, guards, audit trail, and business functions
-- =====================================================================

-- ---------- Who is calling? ----------
-- True only for people with the super_admin role who are also active.
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and ur.role = 'super_admin' and p.is_active
  );
$$;

-- True when SQL runs from the Supabase SQL Editor / service key (never from a browser user).
create or replace function public.is_trusted_context()
returns boolean language sql stable as $$
  select current_user in ('postgres', 'supabase_admin', 'service_role');
$$;

-- ---------- updated_at ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------- Human-friendly codes ----------
create or replace function public.assign_codes()
returns trigger language plpgsql as $$
declare v_short text;
begin
  -- Each table has its own code column, so each branch only touches its own fields.
  if tg_table_name = 'organizations' then
    if new.org_code is null then
      new.org_code := 'ORG-' || new.short_code || '-' || lpad(nextval('public.org_seq')::text, 3, '0');
    end if;
  elsif tg_table_name = 'profiles' then
    if new.staff_code is null then
      new.staff_code := 'STF-' || lpad(nextval('public.staff_seq')::text, 4, '0');
    end if;
  elsif tg_table_name = 'customers' then
    if new.customer_code is null then
      new.customer_code := 'CUS-' || nextval('public.customer_seq');
    end if;
  elsif tg_table_name = 'products' then
    if new.product_code is null then
      select short_code into v_short from public.organizations where id = new.organization_id;
      new.product_code := 'PRD-' || coalesce(v_short, 'XX') || '-' || nextval('public.product_seq');
    end if;
  elsif tg_table_name = 'transactions' then
    if new.txn_code is null then
      new.txn_code := 'TXN-' || to_char(new.occurred_at, 'YYYYMMDD') || '-' || nextval('public.txn_seq');
    end if;
  end if;
  return new;
end $$;

-- ---------- New Supabase Auth user → profile + default "staff" role ----------
-- Nobody becomes Super Admin automatically. See supabase/bootstrap_super_admin.sql.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, coalesce(new.email, ''),
          coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(new.email, ''), '@', 1)));
  insert into public.user_roles (user_id, role) values (new.id, 'staff');
  return new;
end $$;

-- ---------- Internal logging helper (not callable from the browser) ----------
create or replace function public.write_log(
  p_action text, p_module text, p_org uuid default null, p_entity_type text default null,
  p_entity_id text default null, p_details jsonb default '{}'::jsonb, p_status text default 'success'
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_name text; v_role text; v_headers jsonb; v_ip text; v_agent text;
begin
  if auth.uid() is not null then
    select p.full_name, ur.role::text into v_name, v_role
    from public.profiles p left join public.user_roles ur on ur.user_id = p.id
    where p.id = auth.uid();
  end if;
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
    v_ip      := nullif(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), '');
    v_agent   := left(v_headers ->> 'user-agent', 300);
  exception when others then
    v_ip := null; v_agent := null;
  end;
  insert into public.activity_logs (actor_id, actor_name, actor_role, action, module, organization_id,
                                    entity_type, entity_id, details, ip_address, user_agent, status)
  values (auth.uid(), coalesce(v_name, 'System'), v_role, p_action, p_module, p_org,
          p_entity_type, p_entity_id, coalesce(p_details, '{}'::jsonb), v_ip, v_agent, p_status);
end $$;

-- Browser-callable logger for events that happen in the UI (e.g. "Viewed consolidated report").
create or replace function public.log_activity(
  p_action text, p_module text, p_org uuid default null, p_details jsonb default '{}'::jsonb, p_status text default 'success'
) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  perform public.write_log(p_action, p_module, p_org, null, null, p_details, p_status);
end $$;

-- Called right after a successful sign-in.
create or replace function public.record_login()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if exists (select 1 from public.profiles where id = auth.uid() and is_active) then
    update public.profiles set last_login_at = now() where id = auth.uid();
    perform public.write_log('Signed in', 'Authentication');
  end if;
end $$;

-- ---------- Automatic audit trail for important tables ----------
-- Usage: trigger audit_row_change('Module name', 'thing being changed')
create or replace function public.audit_row_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_new jsonb := to_jsonb(new);
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_changes jsonb;
  v_label text;
  v_org uuid;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, jsonb_build_object('from', o.value, 'to', n.value))
      into v_changes
    from jsonb_each(v_new) n
    join jsonb_each(v_old) o using (key)
    where n.value is distinct from o.value
      and n.key not in ('updated_at', 'stock_quantity', 'last_login_at');
    if v_changes is null then return new; end if;          -- nothing worth logging
  end if;

  v_label := coalesce(v_new ->> 'name', v_new ->> 'full_name', v_new ->> 'key', v_new ->> 'user_id', '');
  v_org   := case when tg_table_name = 'organizations' then (v_new ->> 'id')::uuid
                  else nullif(v_new ->> 'organization_id', '')::uuid end;

  perform public.write_log(
    (case tg_op when 'INSERT' then 'Created ' else 'Updated ' end) || tg_argv[1] || ' ' || v_label,
    tg_argv[0], v_org, tg_table_name,
    coalesce(v_new ->> 'id', v_new ->> 'user_id', v_new ->> 'key'),
    case when tg_op = 'UPDATE' then jsonb_build_object('changes', v_changes)
         else jsonb_build_object('record', v_new) end
  );
  return new;
end $$;

-- ---------- Guards: rules the database enforces no matter what the app does ----------

-- Stock can only change through adjust_stock() / record_sale() / set_transaction_status().
create or replace function public.guard_stock_update()
returns trigger language plpgsql as $$
begin
  if new.stock_quantity is distinct from old.stock_quantity
     and coalesce(current_setting('app.stock_rpc', true), '') <> 'on' then
    raise exception 'Stock quantity can only be changed with adjust_stock() so the change is recorded';
  end if;
  return new;
end $$;

-- A new product with starting stock gets an "initial stock" history entry.
create or replace function public.log_initial_stock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.stock_quantity > 0 then
    insert into public.inventory_movements (product_id, organization_id, movement_type, quantity_change,
                                            quantity_before, quantity_after, reason, created_by)
    values (new.id, new.organization_id, 'restock', new.stock_quantity, 0, new.stock_quantity,
            'Initial stock', auth.uid());
  end if;
  return new;
end $$;

-- People may edit only their own name/phone/photo. Org, status and codes need a Super Admin.
create or replace function public.guard_profile_update()
returns trigger language plpgsql as $$
begin
  if not public.is_trusted_context() and not public.is_super_admin() then
    if new.id <> old.id or new.email is distinct from old.email or new.staff_code is distinct from old.staff_code
       or new.organization_id is distinct from old.organization_id or new.is_active is distinct from old.is_active
       or new.last_login_at is distinct from old.last_login_at then
      raise exception 'You can only change your own name, phone and photo' using errcode = '42501';
    end if;
  end if;
  -- Never lock out the last active Super Admin (and never let one deactivate themselves).
  if old.is_active and not new.is_active and exists (
       select 1 from public.user_roles where user_id = old.id and role = 'super_admin') then
    if old.id = auth.uid() then raise exception 'You cannot deactivate your own account'; end if;
    if not exists (select 1 from public.user_roles ur join public.profiles p on p.id = ur.user_id
                   where ur.role = 'super_admin' and p.is_active and p.id <> old.id) then
      raise exception 'At least one active Super Admin must remain';
    end if;
  end if;
  return new;
end $$;

-- Roles: nobody changes their own role, and the last Super Admin can't be removed.
create or replace function public.guard_role_change()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and not public.is_trusted_context()
     and old.user_id = auth.uid() and new.role is distinct from old.role then
    raise exception 'You cannot change your own role' using errcode = '42501';
  end if;
  if old.role = 'super_admin' and (tg_op = 'DELETE' or new.role <> 'super_admin') then
    if not exists (select 1 from public.user_roles ur join public.profiles p on p.id = ur.user_id
                   where ur.role = 'super_admin' and p.is_active and ur.user_id <> old.user_id) then
      raise exception 'At least one active Super Admin must remain';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    new.assigned_by := coalesce(auth.uid(), new.assigned_by);
  end if;
  return coalesce(new, old);
end $$;

-- Append-only tables: no edits, no deletes — for anyone.
create or replace function public.forbid_change()
returns trigger language plpgsql as $$
begin
  raise exception 'Records in % are permanent and cannot be changed or deleted', tg_table_name;
end $$;

-- Transactions: never deleted; only the status may change, and only through set_transaction_status().
create or replace function public.guard_transactions()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Transactions cannot be deleted';
  end if;
  if coalesce(current_setting('app.txn_rpc', true), '') <> 'on' then
    raise exception 'Transactions can only be changed with set_transaction_status()';
  end if;
  if (to_jsonb(new) - 'status' - 'status_changed_at') is distinct from (to_jsonb(old) - 'status' - 'status_changed_at') then
    raise exception 'Only the status of a transaction can change';
  end if;
  return new;
end $$;

-- ---------- Triggers ----------
create trigger trg_orgs_codes     before insert on public.organizations  for each row execute function public.assign_codes();
create trigger trg_profiles_codes before insert on public.profiles       for each row execute function public.assign_codes();
create trigger trg_cust_codes     before insert on public.customers       for each row execute function public.assign_codes();
create trigger trg_products_codes before insert on public.products       for each row execute function public.assign_codes();
create trigger trg_txn_codes      before insert on public.transactions    for each row execute function public.assign_codes();

create trigger trg_orgs_updated     before update on public.organizations   for each row execute function public.set_updated_at();
create trigger trg_profiles_updated before update on public.profiles        for each row execute function public.set_updated_at();
create trigger trg_products_updated before update on public.products        for each row execute function public.set_updated_at();
create trigger trg_cust_updated     before update on public.customers       for each row execute function public.set_updated_at();
create trigger trg_settings_updated before update on public.system_settings for each row execute function public.set_updated_at();

create trigger trg_products_stock_guard  before update on public.products for each row execute function public.guard_stock_update();
create trigger trg_products_initial_stock after insert on public.products for each row execute function public.log_initial_stock();
create trigger trg_profiles_guard        before update on public.profiles for each row execute function public.guard_profile_update();
create trigger trg_roles_guard           before update or delete on public.user_roles for each row execute function public.guard_role_change();

create trigger trg_movements_immutable   before update or delete on public.inventory_movements for each row execute function public.forbid_change();
create trigger trg_items_immutable       before update or delete on public.transaction_items   for each row execute function public.forbid_change();
create trigger trg_logs_immutable        before update or delete on public.activity_logs       for each row execute function public.forbid_change();
create trigger trg_txn_guard             before update or delete on public.transactions        for each row execute function public.guard_transactions();

create trigger trg_audit_orgs     after insert or update on public.organizations   for each row execute function public.audit_row_change('Organizations', 'organization');
create trigger trg_audit_products after insert or update on public.products        for each row execute function public.audit_row_change('Products', 'product');
create trigger trg_audit_profiles after insert or update on public.profiles        for each row execute function public.audit_row_change('Users & Staff', 'staff account');
create trigger trg_audit_roles    after insert or update on public.user_roles      for each row execute function public.audit_row_change('Users & Staff', 'role assignment');
create trigger trg_audit_cust     after insert or update on public.customers       for each row execute function public.audit_row_change('Customers', 'customer');
create trigger trg_audit_settings after insert or update on public.system_settings for each row execute function public.audit_row_change('System Settings', 'setting');

create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- =====================================================================
-- Business functions (each runs as ONE database transaction: all or nothing)
-- =====================================================================

-- ---------- adjust_stock: add / remove / correct stock and record why ----------
-- Types: restock (+), return (+), damage (-)  → quantity must be > 0
--        adjustment → signed quantity (e.g. -3 to fix a count)
create or replace function public.adjust_stock(
  p_product_id uuid, p_type public.movement_type, p_quantity integer, p_reason text, p_reference text default null
) returns public.inventory_movements
language plpgsql security definer set search_path = public as $$
declare
  v_prod public.products; v_delta integer; v_after integer; v_mv public.inventory_movements;
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_type = 'sale' then raise exception 'Sales must be recorded with record_sale()'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'Please enter a reason for this change'; end if;
  if p_quantity is null or p_quantity = 0 then raise exception 'Quantity cannot be zero'; end if;
  if p_type in ('restock', 'return', 'damage') and p_quantity < 0 then
    raise exception 'Quantity must be greater than zero for %', p_type;
  end if;

  select * into v_prod from public.products where id = p_product_id for update;
  if not found then raise exception 'Product not found'; end if;

  v_delta := case when p_type = 'damage' then -p_quantity else p_quantity end;
  v_after := v_prod.stock_quantity + v_delta;
  if v_after < 0 then
    raise exception 'Stock cannot go below zero (current stock: %)', v_prod.stock_quantity;
  end if;

  perform set_config('app.stock_rpc', 'on', true);
  update public.products set stock_quantity = v_after where id = p_product_id;
  perform set_config('app.stock_rpc', 'off', true);

  insert into public.inventory_movements (product_id, organization_id, movement_type, quantity_change,
                                          quantity_before, quantity_after, reason, reference, created_by)
  values (p_product_id, v_prod.organization_id, p_type, v_delta, v_prod.stock_quantity, v_after,
          btrim(p_reason), nullif(btrim(p_reference), ''), auth.uid())
  returning * into v_mv;

  perform public.write_log('Adjusted inventory: ' || v_prod.name || ' ' || to_char(v_delta, 'FMS999999990') || ' units',
                           'Inventory', v_prod.organization_id, 'products', v_prod.id::text,
                           jsonb_build_object('type', p_type, 'before', v_prod.stock_quantity, 'after', v_after,
                                              'reason', btrim(p_reason), 'reference', p_reference));
  return v_mv;
end $$;

-- ---------- record_sale: create a sale AND reduce stock together ----------
-- p_items example: [{"product_id": "…", "quantity": 2}, …]
-- Prices always come from the database, never from the browser.
create or replace function public.record_sale(
  p_organization_id uuid, p_customer_id uuid, p_items jsonb, p_payment_method text,
  p_payment_reference text default null, p_discount numeric default 0,
  p_status public.txn_status default 'completed', p_notes text default null
) returns public.transactions
language plpgsql security definer set search_path = public as $$
declare
  v_line record; v_prod public.products; v_txn public.transactions;
  v_subtotal numeric(12,2) := 0; v_discount numeric(12,2) := coalesce(p_discount, 0);
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_status not in ('completed', 'pending') then raise exception 'A new sale must be completed or pending'; end if;
  if not exists (select 1 from public.organizations where id = p_organization_id and is_active) then
    raise exception 'Organization not found or inactive';
  end if;
  if p_customer_id is not null and not exists (select 1 from public.customers where id = p_customer_id) then
    raise exception 'Customer not found';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one product to the sale';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
             where coalesce((e ->> 'quantity')::int, 0) <= 0 or (e ->> 'product_id') is null) then
    raise exception 'Every item needs a product and a quantity above zero';
  end if;

  -- Pass 1: lock products (in a fixed order to avoid deadlocks), validate, and total up.
  for v_line in
    select (e ->> 'product_id')::uuid as product_id, sum((e ->> 'quantity')::int)::int as qty
    from jsonb_array_elements(p_items) e group by 1 order by 1
  loop
    select * into v_prod from public.products where id = v_line.product_id for update;
    if not found then raise exception 'Product % not found', v_line.product_id; end if;
    if v_prod.organization_id <> p_organization_id then raise exception '% does not belong to this organization', v_prod.name; end if;
    if not v_prod.is_active then raise exception '% is inactive and cannot be sold', v_prod.name; end if;
    if v_prod.stock_quantity < v_line.qty then
      raise exception 'Not enough stock for % (available: %, requested: %)', v_prod.name, v_prod.stock_quantity, v_line.qty;
    end if;
    v_subtotal := v_subtotal + v_prod.price * v_line.qty;
  end loop;

  if v_discount < 0 or v_discount > v_subtotal then raise exception 'Discount must be between 0 and the subtotal'; end if;

  insert into public.transactions (organization_id, customer_id, staff_id, status, payment_method, payment_reference,
                                   subtotal, discount, total, notes)
  values (p_organization_id, p_customer_id, auth.uid(), p_status, p_payment_method, nullif(btrim(p_payment_reference), ''),
          v_subtotal, v_discount, v_subtotal - v_discount, p_notes)
  returning * into v_txn;

  -- Pass 2: write items, reduce stock, record history.
  perform set_config('app.stock_rpc', 'on', true);
  for v_line in
    select (e ->> 'product_id')::uuid as product_id, sum((e ->> 'quantity')::int)::int as qty
    from jsonb_array_elements(p_items) e group by 1 order by 1
  loop
    select * into v_prod from public.products where id = v_line.product_id;
    insert into public.transaction_items (transaction_id, product_id, product_name, sku, quantity, unit_price, line_total)
    values (v_txn.id, v_prod.id, v_prod.name, v_prod.sku, v_line.qty, v_prod.price, v_prod.price * v_line.qty);

    update public.products set stock_quantity = stock_quantity - v_line.qty where id = v_prod.id;

    insert into public.inventory_movements (product_id, organization_id, movement_type, quantity_change,
                                            quantity_before, quantity_after, reason, reference, created_by)
    values (v_prod.id, v_prod.organization_id, 'sale', -v_line.qty, v_prod.stock_quantity,
            v_prod.stock_quantity - v_line.qty, 'Sale ' || v_txn.txn_code, v_txn.txn_code, auth.uid());
  end loop;
  perform set_config('app.stock_rpc', 'off', true);

  perform public.write_log('Recorded sale ' || v_txn.txn_code, 'Transactions', p_organization_id, 'transactions',
                           v_txn.id::text, jsonb_build_object('total', v_txn.total, 'status', v_txn.status));
  return v_txn;
end $$;

-- ---------- set_transaction_status: complete / cancel / refund (stock is returned on cancel or refund) ----------
create or replace function public.set_transaction_status(p_txn_id uuid, p_new_status public.txn_status)
returns public.transactions
language plpgsql security definer set search_path = public as $$
declare
  v_txn public.transactions; v_item record; v_prod public.products;
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  select * into v_txn from public.transactions where id = p_txn_id for update;
  if not found then raise exception 'Transaction not found'; end if;

  if not ((v_txn.status = 'pending'   and p_new_status in ('completed', 'cancelled'))
       or (v_txn.status = 'completed' and p_new_status = 'refunded')) then
    raise exception 'A % transaction cannot be changed to %', v_txn.status, p_new_status;
  end if;

  if p_new_status in ('cancelled', 'refunded') then
    perform set_config('app.stock_rpc', 'on', true);
    for v_item in select * from public.transaction_items where transaction_id = p_txn_id order by product_id loop
      select * into v_prod from public.products where id = v_item.product_id for update;
      update public.products set stock_quantity = stock_quantity + v_item.quantity where id = v_item.product_id;
      insert into public.inventory_movements (product_id, organization_id, movement_type, quantity_change,
                                              quantity_before, quantity_after, reason, reference, created_by)
      values (v_prod.id, v_prod.organization_id, 'return', v_item.quantity, v_prod.stock_quantity,
              v_prod.stock_quantity + v_item.quantity, initcap(p_new_status::text) || ' ' || v_txn.txn_code,
              v_txn.txn_code, auth.uid());
    end loop;
    perform set_config('app.stock_rpc', 'off', true);
  end if;

  perform set_config('app.txn_rpc', 'on', true);
  update public.transactions set status = p_new_status, status_changed_at = now()
  where id = p_txn_id returning * into v_txn;
  perform set_config('app.txn_rpc', 'off', true);

  perform public.write_log(initcap(p_new_status::text) || ' transaction ' || v_txn.txn_code, 'Transactions',
                           v_txn.organization_id, 'transactions', v_txn.id::text,
                           jsonb_build_object('status', p_new_status),
                           case when p_new_status in ('cancelled', 'refunded') then 'warning' else 'success' end);
  return v_txn;
end $$;
