// Tiny per-instance cache for serverless functions.
// Warm Vercel instances keep module state between requests, so repeated and parallel
// requests (the dashboard fires several at once) share one computation instead of
// each re-querying Supabase. A cold instance simply starts empty: this is best-effort.

const store = new Map()
const MAX_ENTRIES = 200

/**
 * Returns a cached value if it is younger than ttlMs; otherwise runs `load` once,
 * even if many callers ask at the same time (in-flight de-duplication).
 * Failed loads are never cached.
 */
export function cached(key, ttlMs, load) {
  const hit = store.get(key)
  const now = Date.now()
  if (hit && hit.expires > now) return hit.promise

  const promise = Promise.resolve().then(load)
  const entry = { promise, expires: now + ttlMs }
  store.set(key, entry)
  promise.catch(() => { if (store.get(key) === entry) store.delete(key) })

  if (store.size > MAX_ENTRIES) {
    for (const [k, v] of store) {
      if (v.expires <= now) store.delete(k)
      if (store.size <= MAX_ENTRIES * 0.75) break
    }
    // Still too big? drop oldest insertions.
    while (store.size > MAX_ENTRIES) store.delete(store.keys().next().value)
  }
  return promise
}

// Seconds-until-expiry of a JWT (no signature check: Supabase verifies it in getUser()).
function tokenExpiryMs(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))
    return Number(payload.exp) * 1000
  } catch { return 0 }
}

/**
 * Caches the result of the Super Admin check per access token.
 * Only positive results are cached, never longer than `ttlMs` or the token's own expiry,
 * so a revoked admin loses access within ttlMs.
 */
const authStore = new Map()
export async function cachedAuthorize(token, ttlMs, check) {
  if (!token) return false
  const now = Date.now()
  const hit = authStore.get(token)
  if (hit && hit.expires > now) return true

  const ok = await check()
  if (ok) {
    const exp = tokenExpiryMs(token)
    const expires = Math.min(now + ttlMs, exp || now + ttlMs)
    if (expires > now) authStore.set(token, { expires })
    if (authStore.size > 500) {
      for (const [k, v] of authStore) if (v.expires <= now) authStore.delete(k)
      while (authStore.size > 500) authStore.delete(authStore.keys().next().value)
    }
  }
  return ok
}

/**
 * Like allRows, but fetches pages in parallel waves instead of one after another.
 * `fetchPage(start, end)` must return an array. Stops at the first short page.
 */
export async function allRowsParallel(fetchPage, pageSize = 1000, concurrency = 4) {
  // Small tables finish after a single request; only a full first page triggers parallel waves.
  const output = [...(await fetchPage(0, pageSize - 1))]
  if (output.length < pageSize) return output
  for (let wave = 1; ; wave += concurrency) {
    const pages = await Promise.all(
      Array.from({ length: concurrency }, (_, i) => {
        const start = (wave + i) * pageSize
        return fetchPage(start, start + pageSize - 1)
      }),
    )
    for (const batch of pages) {
      output.push(...batch)
      if (batch.length < pageSize) return output
    }
  }
}
