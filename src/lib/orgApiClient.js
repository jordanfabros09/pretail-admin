import { supabase } from "./supabaseClient";
import { cachedGet, makeKey, peekCache, prefetch } from "./apiCache";

// Small, rarely-changing answers are also kept across a page reload.
const PERSIST = new Set(["organizations", "overview"]);
const TTL = {
  organizations: 5 * 60 * 1000,
  categories: 5 * 60 * 1000,
  dashboard: 2 * 60 * 1000,
};

// Organization requests can be slow. They are cancellable so that leaving a page frees the browser's few
// connections immediately, instead of making the next click wait in line behind them.
const pendingAborts = new Set();
export function abortPendingRequests() {
  for (const controller of pendingAborts) controller.abort();
  pendingAborts.clear();
}
export const abortDashboardRequests = abortPendingRequests;
export const isAbortError = (error) =>
  error?.name === "AbortError" ||
  /aborted|AbortError/i.test(String(error?.message || ""));

/** Builds a read-only organization API function: api(resource, params) with caching built in. */
export function createOrgApi(prefix, label) {
  async function request(resource, params) {
    if (!supabase)
      throw new Error("Super Admin authentication is not configured.");
    const {
      data: { session },
      error,
    } = await supabase.auth.getSession();
    if (error) throw error;
    if (!session?.access_token)
      throw new Error(
        "Your Super Admin session has expired. Please sign in again.",
      );
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== "")
        search.set(key, String(value));
    }
    const controller = new AbortController();
    pendingAborts.add(controller);
    let response;
    let body;
    try {
      response = await fetch(
        `/api/${prefix}/${encodeURIComponent(resource)}?${search}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            Accept: "application/json",
          },
          credentials: "same-origin",
          signal: controller.signal,
        },
      );
      body = await response.json().catch(() => ({}));
    } finally {
      pendingAborts.delete(controller);
    }
    if (!response.ok)
      throw new Error(
        body.error || `${label} request failed (${response.status}).`,
      );
    return body;
  }

  const keyFor = (resource, params = {}) => makeKey(prefix, resource, params);
  const options = (resource) => ({
    ttl: TTL[resource],
    persist: PERSIST.has(resource),
  });

  const api = (resource, params = {}) =>
    cachedGet(
      keyFor(resource, params),
      () => request(resource, params),
      options(resource),
    );
  /** Cached answer (fresh or stale) or undefined — lets a screen paint instantly. */
  api.peek = (resource, params = {}) => peekCache(keyFor(resource, params));
  /** Start loading in the background so the answer is ready before it is needed. */
  api.prefetch = (resource, params = {}) =>
    prefetch(
      keyFor(resource, params),
      () => request(resource, params),
      options(resource),
    );
  /** Bypass the cache (used by Retry / Refresh buttons). */
  api.fresh = (resource, params = {}) =>
    cachedGet(keyFor(resource, params), () => request(resource, params), {
      ...options(resource),
      force: true,
    });
  return api;
}
