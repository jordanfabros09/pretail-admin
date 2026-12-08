import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_ORG1_SUPABASE_URL
const anonKey = import.meta.env.VITE_ORG1_SUPABASE_ANON_KEY

export const isOrg1SupabaseConfigured = Boolean(url && anonKey)

// Organization 1 is a separate Supabase project. This client uses its public
// publishable/anon key and does not share the Super Admin auth session.
export const org1Supabase = isOrg1SupabaseConfigured
  ? createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    })
  : null
