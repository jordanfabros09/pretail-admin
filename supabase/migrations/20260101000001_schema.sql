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
