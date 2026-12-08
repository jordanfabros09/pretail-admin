-- =====================================================================
-- Migration 12 (Stage 8): final permission tidy-up
-- Sequences created after migration 3 inherited Supabase's default grants. Lock them down.
-- =====================================================================
revoke all on all sequences in schema public from anon;
-- activity_logs_seq is only ever used inside the secured logging function, never by a signed-in user directly
revoke all on sequence public.activity_logs_seq from authenticated;
