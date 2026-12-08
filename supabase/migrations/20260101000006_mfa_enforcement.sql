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
