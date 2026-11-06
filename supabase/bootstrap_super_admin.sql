-- =====================================================================
-- Make YOUR account the Super Admin (run ONCE, after the 5 migrations)
--
-- 1. Supabase Dashboard → Authentication → Users → "Add user" → "Create new user".
--    Enter your email + a strong password and tick "Auto Confirm User".
-- 2. Change the two values below, then run this in the SQL Editor.
-- =====================================================================
do $$
declare
  v_email text := 'jordanfabros12@gmail.com';   -- ← your email (the one you just created)
  v_name  text := 'Jordan Fabros';              -- ← your full name
  v_id    uuid;
begin
  select id into v_id from auth.users where lower(email) = lower(v_email);
  if v_id is null then
    raise exception 'No Auth user found for %. Create it first in Authentication → Users.', v_email;
  end if;
  update public.profiles   set full_name = v_name, is_active = true where id = v_id;
  update public.user_roles set role = 'super_admin'                where user_id = v_id;
  raise notice 'Done: % is now the Super Admin.', v_email;
end $$;
