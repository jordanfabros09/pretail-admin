// Small helpers so every screen talks to Supabase the same way.

// Throws if Supabase returned an error; otherwise returns the data (or { data, count }).
export function unwrap(result) {
  if (result.error) throw result.error
  return result.count !== undefined && result.count !== null ? { data: result.data, count: result.count } : result.data
}

// Text typed in a search box must not break PostgREST's filter syntax.
export const cleanSearch = (q = '') => q.trim().replace(/[%,()*\\]/g, ' ').replace(/\s+/g, ' ')

// Turn a database error into a sentence a person can act on.
export function dbMessage(error) {
  if (!error) return 'Something went wrong.'
  const msg = error.message || ''
  if (error.code === '23505') {
    if (/sku/i.test(msg)) return 'That SKU is already used by another product.'
    if (/organizations_(name|short_code)/i.test(msg)) return 'An organization with that name or code already exists.'
    return 'A record with those details already exists.'
  }
  if (error.code === '23514') return 'One of the values is outside the allowed range.'
  if (error.code === '23503') return 'This record is linked to other data and can’t be changed that way.'
  if (error.code === '42501' || /row-level security|permission denied/i.test(msg)) return 'You don’t have permission to do that.'
  if (/failed to fetch|network/i.test(msg)) return 'Can’t reach the server. Check your connection.'
  if (error.code === 'P0001') return msg                    // our own readable messages from SQL functions
  return 'Something went wrong. Please try again.'
}
