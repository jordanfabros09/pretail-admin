// Entry point on Supabase. All logic lives in handler.ts so it can be tested.
// Supabase injects SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY automatically.
// You only add one secret yourself: SITE_URL (your app's address) – see SUPABASE_SETUP.md.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { createHandler } from './handler.ts'

// deno-lint-ignore no-explicit-any
const D = (globalThis as any).Deno

D.serve(createHandler({
  env: {
    supabaseUrl: D.env.get('SUPABASE_URL')!,
    anonKey: D.env.get('SUPABASE_ANON_KEY')!,
    serviceKey: D.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    siteUrl: (D.env.get('SITE_URL') ?? 'http://localhost:5173').replace(/\/$/, ''),
  },
  createClient,
}))
