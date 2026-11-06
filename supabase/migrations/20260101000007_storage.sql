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
