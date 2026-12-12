import { supabase } from './supabaseClient'

/** Read-only Organization 2 (P Retail Clothing) API. Only the Super Admin access token is sent. */
export async function org2Api(resource, params = {}) {
  if (!supabase) throw new Error('Super Admin authentication is not configured.')
  const { data: { session }, error } = await supabase.auth.getSession()
  if (error) throw error
  if (!session?.access_token) throw new Error('Your Super Admin session has expired. Please sign in again.')

  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
  }
  const response = await fetch(`/api/org2/${encodeURIComponent(resource)}?${search}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${session.access_token}`, Accept: 'application/json' },
    credentials: 'same-origin',
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || `Clothing organization request failed (${response.status}).`)
  return body
}
