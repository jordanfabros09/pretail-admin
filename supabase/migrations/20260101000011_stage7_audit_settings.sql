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
