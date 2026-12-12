// Client-side cache for the read-only organization APIs.
//
// - fresh entries (younger than `ttl`) are returned without touching the network
// - stale entries (up to `maxAge`) can be shown instantly via peek() while a refresh runs
// - identical requests made at the same time share one network call
// - everything belongs to one signed-in user and is wiped on sign-out / user change
// - small entries marked `persist` survive a page reload (sessionStorage, same tab only)

const DEFAULT_TTL = 30 * 1000            // no refetch inside 30 s
const DEFAULT_MAX_AGE = 10 * 60 * 1000   // can be shown instantly for 10 min while refreshing
const STORAGE_KEY = 'pretail.apiCache.v1'
const PERSIST_LIMIT = 200 * 1024

const entries = new Map()   // key -> { data, at }
const inflight = new Map()  // key -> Promise
let owner = null
let persistTimer = null

const stableKey = (parts) => JSON.stringify(parts, (_k, v) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== null && x !== '').sort(([a], [b]) => (a < b ? -1 : 1))) : v)
export const makeKey = (...parts) => stableKey(parts)

function storage() {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage } catch { return null }
}

function schedulePersist() {
  if (persistTimer || !owner) return
  persistTimer = setTimeout(() => {
    persistTimer = null
    const store = storage()
    if (!store || !owner) return
    try {
      const out = {}
      for (const [key, entry] of entries) if (entry.persist) out[key] = { data: entry.data, at: entry.at }
      store.setItem(STORAGE_KEY, JSON.stringify({ owner, entries: out }))
    } catch { /* quota or privacy mode: persistence is optional */ }
  }, 250)
}

/** Call whenever the signed-in user changes (null = signed out). Must run BEFORE pages read the cache. */
export function setApiCacheOwner(userId) {
  const next = userId || null
  if (next === owner) return
  entries.clear()
  inflight.clear()
  owner = next
  const store = storage()
  if (!store) return
  try {
    const saved = JSON.parse(store.getItem(STORAGE_KEY) || 'null')
    if (next && saved?.owner === next) {
      const now = Date.now()
      for (const [key, entry] of Object.entries(saved.entries || {})) {
        if (now - entry.at < DEFAULT_MAX_AGE) entries.set(key, { data: entry.data, at: entry.at, persist: true })
      }
    } else {
      store.removeItem(STORAGE_KEY)
    }
  } catch { store.removeItem(STORAGE_KEY) }
}

export function clearApiCache() {
  entries.clear()
  inflight.clear()
  const store = storage()
  try { store?.removeItem(STORAGE_KEY) } catch { /* ignore */ }
}

/** Synchronous look at the cache: returns the data (fresh or stale) or undefined. */
export function peekCache(key, maxAge = DEFAULT_MAX_AGE) {
  if (!owner) return undefined
  const hit = entries.get(key)
  return hit && Date.now() - hit.at < maxAge ? hit.data : undefined
}

/**
 * cachedGet(key, fetcher, { ttl, persist, force, cacheIf })
 * Resolves from cache when fresh, joins an identical in-flight request, otherwise fetches.
 */
export function cachedGet(key, fetcher, { ttl = DEFAULT_TTL, persist = false, force = false, cacheIf } = {}) {
  if (!owner) return fetcher()   // not signed in (or tests without auth): behave exactly like before
  const hit = entries.get(key)
  if (!force && hit && Date.now() - hit.at < ttl) return Promise.resolve(hit.data)
  const running = inflight.get(key)
  if (running) return running
  const promise = Promise.resolve().then(fetcher).then((data) => {
    // `cacheIf` lets callers refuse to remember partial answers (e.g. one source was down).
    if (owner && (!cacheIf || cacheIf(data))) {
      entries.set(key, { data, at: Date.now(), persist })
      if (persist) {
        try { if (JSON.stringify(data).length > PERSIST_LIMIT) entries.get(key).persist = false } catch { entries.get(key).persist = false }
        schedulePersist()
      }
    }
    return data
  }).finally(() => { if (inflight.get(key) === promise) inflight.delete(key) })
  inflight.set(key, promise)
  return promise
}

/** Warm the cache in the background (errors are ignored). */
export function prefetch(key, fetcher, options) {
  cachedGet(key, fetcher, options).catch(() => {})
}
