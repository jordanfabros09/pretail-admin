import { supabase } from './supabaseClient'

// Calls the "staff-admin" Edge Function (the only server-side code that uses the secret key).
// Throws an Error whose message is safe to show on screen.
export async function callStaffAdmin(body) {
  const { data, error } = await supabase.functions.invoke('staff-admin', { body })
  if (error) {
    let message = 'Couldn’t reach the staff service. Make sure the Edge Function is deployed (see SUPABASE_SETUP.md).'
    try { const j = await error.context.json(); if (j?.error) message = j.error } catch { /* keep default */ }
    throw new Error(message)
  }
  if (data?.error) throw new Error(data.error)
  return data
}
