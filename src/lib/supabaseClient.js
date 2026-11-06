import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

// True once you have created your .env file (see SUPABASE_SETUP.md).
export const isSupabaseConfigured = Boolean(url && anonKey && !url.includes('your-project-ref'))

// "Remember me": ticked → the session survives closing the browser (localStorage).
// Unticked → it ends when the browser tab/window closes (sessionStorage).
const REMEMBER_KEY = 'pretail.remember'
export const setRemember = (value) => localStorage.setItem(REMEMBER_KEY, String(value))

const storage = {
  getItem: (key) => localStorage.getItem(key) ?? sessionStorage.getItem(key),
  setItem: (key, value) => {
    const remember = localStorage.getItem(REMEMBER_KEY) !== 'false'
    ;(remember ? localStorage : sessionStorage).setItem(key, value)
    ;(remember ? sessionStorage : localStorage).removeItem(key)
  },
  removeItem: (key) => { localStorage.removeItem(key); sessionStorage.removeItem(key) },
}

// Only the PUBLIC anon key is used here. Row Level Security in the database protects the data.
export const supabase = isSupabaseConfigured
  ? createClient(url, anonKey, { auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
  : null
