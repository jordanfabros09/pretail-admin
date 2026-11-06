-- =====================================================================
-- P Retail Company – Migration 1: tables, constraints, indexes
-- Run order: 1 schema → 2 functions → 3 rls → 4 views_reports → 5 initial_data
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;   -- fast "contains" search

-- ---------- Enumerated types ----------
create type public.app_role      as enum ('super_admin', 'org_manager', 'staff');
create type public.txn_status    as enum ('completed', 'pending', 'refunded', 'cancelled');
create type public.movement_type as enum ('restock', 'sale', 'return', 'damage', 'adjustment');

-- ---------- Sequences used to build readable codes (ORG-EL-001, PRD-EL-10482, TXN-20260929-1001 …) ----------
create sequence public.org_seq      start 1;
create sequence public.staff_seq    start 1;
create sequence public.customer_seq start 10000;
create sequence public.product_seq  start 10000;
create sequence public.txn_seq      start 1000;

-- ---------- organizations ----------
create table public.organizations (
  id          uuid primary key default gen_random_uuid(),
  org_code    text unique,                                   -- filled automatically, e.g. ORG-EL-001
  short_code  text not null unique check (short_code ~ '^[A-Z]{2,4}$'),
  name        text not null unique check (char_length(btrim(name)) >= 2),
  description text,
  manager_id  uuid,                                          -- FK added below (profiles is created next)
  is_active   boolean not null default true,                 -- "deactivate" instead of delete
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- profiles (one row per Supabase Auth user) ----------
create table public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  staff_code      text unique,                               -- e.g. STF-0001
  full_name       text not null default '',
  email           text not null,
  phone           text,
  avatar_url      text,
  organization_id uuid references public.organizations(id),  -- null = all organizations
  is_active       boolean not null default true,
  last_login_at   timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

alter table public.organizations
  add constraint organizations_manager_fk
  foreign key (manager_id) references public.profiles(id) on delete set null;

-- ---------- user_roles (kept apart from profiles so people can never edit their own role) ----------
create table public.user_roles (
  user_id     uuid primary key references public.profiles(id) on delete cascade,
  role        public.app_role not null default 'staff',
  assigned_by uuid,
  updated_at  timestamptz not null default now()
);

-- ---------- categories ----------
create table public.categories (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name            text not null check (char_length(btrim(name)) >= 2),
  created_at      timestamptz not null default now(),
  unique (organization_id, name)
);

-- ---------- products ----------
create table public.products (
  id                uuid primary key default gen_random_uuid(),
  product_code      text unique,                             -- e.g. PRD-EL-10482
  sku               text not null unique check (char_length(btrim(sku)) >= 2),
  name              text not null check (char_length(btrim(name)) >= 2),
  description       text,
  organization_id   uuid not null references public.organizations(id),
  category_id       uuid references public.categories(id),
  price             numeric(12,2) not null check (price >= 0),
  stock_quantity    integer not null default 0 check (stock_quantity >= 0),
  reorder_threshold integer not null default 10 check (reorder_threshold >= 0),
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- ---------- inventory_movements (append-only history of every stock change) ----------
create table public.inventory_movements (
  id              uuid primary key default gen_random_uuid(),
  product_id      uuid not null references public.products(id),
  organization_id uuid not null references public.organizations(id),
  movement_type   public.movement_type not null,
  quantity_change integer not null check (quantity_change <> 0),
  quantity_before integer not null check (quantity_before >= 0),
  quantity_after  integer not null check (quantity_after >= 0),
  reason          text,
  reference       text,                                      -- e.g. PO-84921 or a transaction code
  created_by      uuid,                                      -- no FK on purpose: history must survive user changes
  created_at      timestamptz not null default now(),
  check (quantity_after = quantity_before + quantity_change)
);

-- ---------- customers ----------
create table public.customers (
  id            uuid primary key default gen_random_uuid(),
  customer_code text unique,                                 -- e.g. CUS-18426
  full_name     text not null check (char_length(btrim(full_name)) >= 2),
  email         text,
  phone         text,
  status        text not null default 'active' check (status in ('active', 'inactive', 'vip')),
  notes         text,
  created_at    timestamptz not null default now(),          -- "member since"
  updated_at    timestamptz not null default now()
);
create unique index customers_email_key on public.customers (lower(email)) where email is not null;

-- ---------- transactions ----------
create table public.transactions (
  id                uuid primary key default gen_random_uuid(),
  txn_code          text unique,                             -- e.g. TXN-20260929-1001
  organization_id   uuid not null references public.organizations(id),
  customer_id       uuid references public.customers(id),
  staff_id          uuid references public.profiles(id),
  status            public.txn_status not null default 'completed',
  payment_method    text not null check (payment_method in ('cash','visa','mastercard','apple_pay','bank_transfer','other')),
  payment_reference text,                                    -- e.g. "Visa ending 4012"
  subtotal          numeric(12,2) not null check (subtotal >= 0),
  discount          numeric(12,2) not null default 0 check (discount >= 0),
  total             numeric(12,2) not null check (total >= 0),
  notes             text,
  occurred_at       timestamptz not null default now(),
  status_changed_at timestamptz,
  created_at        timestamptz not null default now(),
  check (discount <= subtotal),
  check (total = subtotal - discount)
);

-- ---------- transaction_items ----------
create table public.transaction_items (
  id             uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id),
  product_id     uuid not null references public.products(id),
  product_name   text not null,                              -- snapshot, so history never changes
  sku            text not null,
  quantity       integer not null check (quantity > 0),
  unit_price     numeric(12,2) not null check (unit_price >= 0),
  line_total     numeric(12,2) not null,
  check (line_total = quantity * unit_price)
);

-- ---------- activity_logs (append-only audit trail) ----------
create table public.activity_logs (
  id              uuid primary key default gen_random_uuid(),
  actor_id        uuid,                                      -- no FK: the log must outlive the user
  actor_name      text,
  actor_role      text,
  action          text not null,
  module          text not null,
  organization_id uuid,
  entity_type     text,
  entity_id       text,
  details         jsonb not null default '{}'::jsonb,
  ip_address      text,
  user_agent      text,
  status          text not null default 'success' check (status in ('success','warning','pending','failed')),
  created_at      timestamptz not null default now()
);

-- ---------- system_settings ----------
create table public.system_settings (
  key        text primary key,
  value      jsonb not null,
  category   text not null default 'general',
  updated_by uuid,
  updated_at timestamptz not null default now()
);

-- ---------- Indexes for the searches and filters the screens use ----------
create index profiles_org_idx            on public.profiles (organization_id);
create index profiles_name_trgm          on public.profiles using gin (full_name extensions.gin_trgm_ops);
create index products_org_idx            on public.products (organization_id);
create index products_category_idx       on public.products (category_id);
create index products_active_idx         on public.products (is_active);
create index products_name_trgm          on public.products using gin (name extensions.gin_trgm_ops);
create index movements_product_idx       on public.inventory_movements (product_id, created_at desc);
create index movements_org_idx           on public.inventory_movements (organization_id, created_at desc);
create index customers_name_trgm         on public.customers using gin (full_name extensions.gin_trgm_ops);
create index customers_status_idx        on public.customers (status);
create index txn_org_date_idx            on public.transactions (organization_id, occurred_at desc);
create index txn_date_idx                on public.transactions (occurred_at desc);
create index txn_status_idx              on public.transactions (status);
create index txn_customer_idx            on public.transactions (customer_id);
create index txn_items_txn_idx           on public.transaction_items (transaction_id);
create index txn_items_product_idx       on public.transaction_items (product_id);
create index logs_created_idx            on public.activity_logs (created_at desc);
create index logs_module_idx             on public.activity_logs (module);
create index logs_org_idx                on public.activity_logs (organization_id);
create index logs_actor_idx              on public.activity_logs (actor_id);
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
-- =====================================================================
-- Migration 5: the three organizations and default settings (safe to re-run)
-- =====================================================================
insert into public.organizations (short_code, name, description) values
  ('EL', 'Electronics', 'Consumer electronics, computing and accessories'),
  ('CL', 'Clothing',    'Apparel, knitwear and outerwear'),
  ('FU', 'Furniture',   'Living, dining and office furniture')
on conflict (short_code) do nothing;

insert into public.system_settings (key, value, category) values
  ('company_name',            '"P Retail Company"',        'general'),
  ('support_email',           '"support@pretail.co"',      'general'),
  ('contact_phone',           '"+1 312 555 0100"',         'general'),
  ('require_2fa',             'true',                      'security'),
  ('complex_passwords',       'true',                      'security'),
  ('session_timeout_minutes', '30',                        'security'),
  ('password_expiry_days',    '90',                        'security'),
  ('require_manager_approval','true',                      'roles'),
  ('restrict_cross_org_data', 'true',                      'roles'),
  ('quarterly_access_review', 'true',                      'roles'),
  ('notify_low_stock',        'true',                      'notifications'),
  ('notify_txn_exceptions',   'true',                      'notifications'),
  ('notify_security_alerts',  'true',                      'notifications'),
  ('weekly_summary',          'true',                      'notifications'),
  ('delivery_email',          '""',                        'notifications'),
  ('currency',                '"USD"',                     'preferences'),
  ('date_format',             '"MMM D, YYYY"',             'preferences'),
  ('language',                '"en-US"',                   'preferences'),
  ('timezone',                '"America/Chicago"',         'preferences'),
  ('low_stock_default_threshold', '10',                    'preferences')
on conflict (key) do nothing;
-- =====================================================================
-- Migration 6: server-side two-factor enforcement
-- If a person has enrolled an authenticator app (2FA), the database only treats them as Super Admin
-- when their session has passed the 2FA step (aal2). A stolen password alone is then useless.
-- =====================================================================
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and ur.role = 'super_admin' and p.is_active
  )
  and (
    coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
  );
$$;
-- =====================================================================
-- Migration 7: file storage for profile photos and the company logo
-- avatars  → each person can manage files only inside a folder named after their own user id
-- branding → only the Super Admin (company logo)
-- Both buckets are public-read (images are shown in the UI), limited to 2 MB, PNG/JPG/WebP only.
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars',  'avatars',  true, 2097152, array['image/png', 'image/jpeg', 'image/webp']),
  ('branding', 'branding', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy avatars_select on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy branding_select on storage.objects for select to authenticated
  using (bucket_id = 'branding' and public.is_super_admin());
create policy branding_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'branding' and public.is_super_admin());
create policy branding_update on storage.objects for update to authenticated
  using (bucket_id = 'branding' and public.is_super_admin()) with check (bucket_id = 'branding' and public.is_super_admin());
create policy branding_delete on storage.objects for delete to authenticated
  using (bucket_id = 'branding' and public.is_super_admin());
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
-- =====================================================================
-- Migration 11 (Stage 7): tamper-evident audit log, audit reviews, validated system settings
-- =====================================================================

-- ---------- 1. Tamper-evident hash chain on activity_logs ----------
-- Every entry stores a fingerprint (row_hash) that covers its own content AND the previous entry's fingerprint.
-- Changing or removing any past entry breaks every fingerprint after it, and verify_audit_chain() reports it.
alter table public.activity_logs add column seq bigint, add column prev_hash text, add column row_hash text;
create sequence public.activity_logs_seq;

create or replace function public.log_row_hash(l public.activity_logs, prev text)
returns text language sql stable as $$
  select encode(sha256(convert_to(concat_ws('|',
    l.seq, coalesce(prev, ''), l.id,
    to_char(l.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
    coalesce(l.actor_id::text, ''), l.action, l.module, l.status, coalesce(l.entity_id, ''), l.details::text
  ), 'UTF8')), 'hex');
$$;

-- Give existing entries (from earlier stages) their place in the chain, oldest first.
alter table public.activity_logs disable trigger trg_logs_immutable;
do $$
declare r public.activity_logs; prev text := null; h text; n bigint;
begin
  with ordered as (select id, row_number() over (order by created_at, id) as rn from public.activity_logs)
  update public.activity_logs l set seq = o.rn from ordered o where o.id = l.id;
  for r in select * from public.activity_logs order by seq loop
    h := public.log_row_hash(r, prev);
    update public.activity_logs set prev_hash = prev, row_hash = h where id = r.id;
    prev := h;
  end loop;
  select max(seq) into n from public.activity_logs;
  perform setval('public.activity_logs_seq', coalesce(n, 1), n is not null);
end $$;
alter table public.activity_logs enable trigger trg_logs_immutable;

alter table public.activity_logs alter column seq set not null, alter column row_hash set not null;
alter table public.activity_logs add constraint activity_logs_seq_key unique (seq);

-- New entries are chained one at a time (the lock keeps the order exact even when two things happen at once).
create or replace function public.chain_activity_log()
returns trigger language plpgsql as $$
declare v_prev text;
begin
  perform pg_advisory_xact_lock(727001);
  select row_hash into v_prev from public.activity_logs order by seq desc limit 1;
  new.seq := nextval('public.activity_logs_seq');
  new.prev_hash := v_prev;
  new.row_hash := public.log_row_hash(new, v_prev);
  return new;
end $$;
create trigger trg_logs_chain before insert on public.activity_logs for each row execute function public.chain_activity_log();

-- ---------- 2. Audit reviews: warnings and failures wait for a Super Admin to review them ----------
create table public.audit_reviews (
  log_id        uuid primary key references public.activity_logs(id),
  reviewed_by   uuid,
  reviewed_name text,
  reviewed_at   timestamptz not null default now(),
  note          text
);
alter table public.audit_reviews enable row level security;
revoke all on public.audit_reviews from anon, authenticated;
grant select on public.audit_reviews to authenticated;
create policy reviews_select on public.audit_reviews for select to authenticated using (public.is_super_admin());
create trigger trg_reviews_immutable before update or delete on public.audit_reviews for each row execute function public.forbid_change();

create view public.v_activity_logs with (security_invoker = true) as
select l.id, l.seq, l.created_at, l.actor_id, l.actor_name, l.actor_role, l.action, l.module, l.organization_id,
       o.name as organization_name, l.entity_type, l.entity_id, l.details, l.ip_address, l.user_agent, l.status,
       l.prev_hash, l.row_hash, r.reviewed_at, r.reviewed_name, r.note as review_note,
       (l.status in ('warning', 'failed') and r.log_id is null) as needs_review
from public.activity_logs l
left join public.organizations o on o.id = l.organization_id
left join public.audit_reviews r on r.log_id = l.id;
revoke all on public.v_activity_logs from anon;
grant select on public.v_activity_logs to authenticated;

create or replace function public.review_log(p_log uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text; v_seq bigint;
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  select seq into v_seq from public.activity_logs where id = p_log;
  if v_seq is null then raise exception 'Audit event not found'; end if;
  if exists (select 1 from public.audit_reviews where log_id = p_log) then raise exception 'This event was already reviewed'; end if;
  select full_name into v_name from public.profiles where id = auth.uid();
  insert into public.audit_reviews (log_id, reviewed_by, reviewed_name, note) values (p_log, auth.uid(), v_name, nullif(btrim(p_note), ''));
  perform public.write_log('Reviewed audit event #' || v_seq, 'Audit Log', null, 'activity_logs', p_log::text);
end $$;

-- ---------- 3. Integrity checks ----------
create or replace function public.verify_log_event(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare l public.activity_logs; v_prev text;
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  select * into l from public.activity_logs where id = p_id;
  if not found then raise exception 'Audit event not found'; end if;
  select row_hash into v_prev from public.activity_logs where seq < l.seq order by seq desc limit 1;
  return jsonb_build_object('ok', l.row_hash = public.log_row_hash(l, l.prev_hash) and l.prev_hash is not distinct from v_prev, 'seq', l.seq);
end $$;

-- Checks the most recent p_limit entries: every fingerprint must match its content and link to the one before.
create or replace function public.verify_audit_chain(p_limit int default 20000)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r public.activity_logs; v_prev text; v_first boolean := true; v_checked int := 0; v_bad bigint := null;
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  for r in select * from (select * from public.activity_logs order by seq desc limit greatest(p_limit, 1)) s order by seq loop
    if not v_first and r.prev_hash is distinct from v_prev then v_bad := coalesce(v_bad, r.seq); end if;
    if r.row_hash <> public.log_row_hash(r, r.prev_hash) then v_bad := coalesce(v_bad, r.seq); end if;
    v_prev := r.row_hash; v_first := false; v_checked := v_checked + 1;
  end loop;
  return jsonb_build_object('ok', v_bad is null, 'checked', v_checked, 'first_bad_seq', v_bad,
                            'total', (select count(*) from public.activity_logs),
                            'oldest', (select min(created_at) from public.activity_logs));
end $$;

-- KPI cards for the Activity Logs screen. "Today" is the viewer's local day.
create or replace function public.log_kpis(p_day date default current_date, p_tz text default 'UTC')
returns jsonb language plpgsql stable as $$
declare v jsonb;
begin
  if not public.is_super_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if not exists (select 1 from pg_timezone_names where name = p_tz) then raise exception 'Unknown time zone'; end if;
  select jsonb_build_object(
    'events_today',   count(*),
    'modules_today',  count(distinct module),
    'success_today',  count(*) filter (where status = 'success'),
    'warnings_today', count(*) filter (where status = 'warning'),
    'failed_today',   count(*) filter (where status = 'failed'),
    'pending_review', (select count(*) from public.v_activity_logs where needs_review)
  ) into v
  from public.activity_logs
  where (created_at at time zone p_tz) >= p_day::timestamp and (created_at at time zone p_tz) < p_day::timestamp + interval '1 day';
  return v;
end $$;

-- ---------- 4. System settings: only known keys, only sensible values ----------
create or replace function public.validate_setting()
returns trigger language plpgsql as $$
declare t text := jsonb_typeof(new.value); v text := new.value #>> '{}';
begin
  case new.key
    when 'company_name' then
      if t <> 'string' or char_length(btrim(v)) not between 2 and 100 then raise exception 'Company name must be 2–100 characters'; end if;
    when 'support_email', 'delivery_email' then
      if t <> 'string' or not (v = '' or v ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then raise exception '% must be a valid email address', new.key; end if;
    when 'contact_phone' then
      if t <> 'string' or not (v = '' or v ~ '^[+()0-9 -]{7,20}$') then raise exception 'Contact phone is not valid'; end if;
    when 'logo_url' then
      if t <> 'string' or not (v = '' or (v like 'https://%' and char_length(v) <= 500)) then raise exception 'Logo address must be an https link'; end if;
    when 'require_2fa', 'complex_passwords', 'require_manager_approval', 'restrict_cross_org_data', 'quarterly_access_review',
         'notify_low_stock', 'notify_txn_exceptions', 'notify_security_alerts', 'weekly_summary' then
      if t <> 'boolean' then raise exception '% must be on or off', new.key; end if;
    when 'session_timeout_minutes' then
      if t <> 'number' or v::numeric <> trunc(v::numeric) or v::int not between 5 and 1440 then raise exception 'Session timeout must be 5–1440 minutes'; end if;
    when 'password_expiry_days' then
      if t <> 'number' or v::numeric not in (0, 30, 60, 90, 180, 365) then raise exception 'Password expiry must be 0 (never), 30, 60, 90, 180 or 365 days'; end if;
    when 'low_stock_default_threshold' then
      if t <> 'number' or v::numeric <> trunc(v::numeric) or v::int not between 0 and 10000 then raise exception 'Default low-stock threshold must be 0–10000'; end if;
    when 'currency' then
      if t <> 'string' or v not in ('USD', 'EUR', 'GBP', 'PHP', 'JPY', 'CAD', 'AUD') then raise exception 'Unsupported currency'; end if;
    when 'date_format' then
      if t <> 'string' or v not in ('MMM D, YYYY', 'D MMM YYYY', 'YYYY-MM-DD', 'MM/DD/YYYY', 'DD/MM/YYYY') then raise exception 'Unsupported date format'; end if;
    when 'language' then
      if t <> 'string' or v <> 'en-US' then raise exception 'Only English (US) is available'; end if;
    when 'timezone' then
      if t <> 'string' or not exists (select 1 from pg_timezone_names where name = v) then raise exception 'Unknown time zone'; end if;
    else raise exception 'Unknown setting "%"', new.key;
  end case;
  return new;
end $$;
create trigger trg_settings_validate before insert or update on public.system_settings for each row execute function public.validate_setting();

insert into public.system_settings (key, value, category) values ('logo_url', '""', 'general') on conflict (key) do nothing;

-- ---------- 5. Permissions for the new functions ----------
revoke execute on function public.log_row_hash(public.activity_logs, text), public.chain_activity_log(), public.validate_setting() from public, anon, authenticated;
revoke execute on function public.review_log(uuid, text), public.verify_log_event(uuid), public.verify_audit_chain(int), public.log_kpis(date, text) from public, anon;
grant  execute on function public.review_log(uuid, text), public.verify_log_event(uuid), public.verify_audit_chain(int), public.log_kpis(date, text) to authenticated;
-- =====================================================================
-- Migration 12 (Stage 8): final permission tidy-up
-- Sequences created after migration 3 inherited Supabase's default grants. Lock them down.
-- =====================================================================
revoke all on all sequences in schema public from anon;
-- activity_logs_seq is only ever used inside the secured logging function, never by a signed-in user directly
revoke all on sequence public.activity_logs_seq from authenticated;
