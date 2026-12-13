import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./supabaseClient";
import { companyOrgApi } from "./companyOrgApi";
import { firstDayOfMonthOffset } from "./monthlySales";
import { abortDashboardRequests } from "./orgApiClient";

const CACHE_ENDPOINT = "/api/dashboard-cache";
const freshForMs = 60_000;

function cacheKey(params) {
  return [
    "dashboard-v3",
    params.organizationId || "all",
    params.from || "none",
    params.to || "none",
    params.previousFrom || "none",
    params.previousTo || "none",
    params.historyFrom,
    params.today,
  ].join(":");
}

async function authHeaders() {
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
  return {
    Authorization: `Bearer ${session.access_token}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

async function readPersistentCache(key) {
  const headers = await authHeaders();
  const response = await fetch(
    `${CACHE_ENDPOINT}?key=${encodeURIComponent(key)}`,
    { headers, credentials: "same-origin" },
  );
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      body.error || `Dashboard cache request failed (${response.status}).`,
    );
  return body;
}

async function writePersistentCache(key, payload) {
  const headers = await authHeaders();
  const response = await fetch(CACHE_ENDPOINT, {
    method: "POST",
    headers,
    credentials: "same-origin",
    body: JSON.stringify({ key, payload }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      body.error || `Dashboard cache save failed (${response.status}).`,
    );
  return body;
}

const empty = (data = null, error = null) => ({ data, error });

// A day-independent "latest snapshot" per organization + preset + chart window. The normal key contains
// today's date, so the first visit of a new day has no exact entry; this one lets yesterday's numbers
// paint instantly while today's load runs behind them.
function lastKey(params) {
  if (!params.preset || params.preset === "custom") return null;
  return [
    "dashboard-v3-last",
    params.organizationId || "all",
    params.preset,
    params.monthlyMonths || 60,
  ].join(":");
}

async function savePersistent(keys, bundle) {
  await Promise.all(
    keys.filter(Boolean).map((k) =>
      writePersistentCache(k, bundle).catch((error) => {
        console.warn(
          "Dashboard data loaded, but the persistent cache could not be saved:",
          error?.message,
        );
      }),
    ),
  );
}

// After the page has been open a while, quietly load the other chart windows (1Y / 3Y / 5Y), ONE at a
// time, so switching is instant later. It starts late and stops the moment the page is left, so it can
// never hold up a click on another page.
const warmed = new Set();
let warmTimer = null;
let warmGeneration = 0;
function warmOtherWindows(params) {
  const sig = JSON.stringify([params.from, params.to, params.today]);
  if (warmed.has(sig)) return;
  warmed.add(sig);
  const queue = [12, 36, 60].filter(
    (months) => months !== (params.monthlyMonths || 60),
  );
  const generation = warmGeneration;
  const next = () => {
    if (generation !== warmGeneration) return;
    const months = queue.shift();
    if (!months) return;
    companyOrgApi(
      "dashboard",
      apiParams({
        ...params,
        monthlyMonths: months,
        historyFrom: firstDayOfMonthOffset(months - 1),
      }),
    )
      .catch(() => {})
      .finally(() => {
        if (generation === warmGeneration) warmTimer = setTimeout(next, 1000);
      });
  };
  warmTimer = setTimeout(next, 10_000);
}
function stopWarming() {
  warmGeneration += 1;
  clearTimeout(warmTimer);
  warmTimer = null;
  warmed.clear();
}

const apiParams = (params) => ({
  organizationId: params.organizationId,
  from: params.from,
  to: params.to,
  previousFrom: params.previousFrom,
  previousTo: params.previousTo,
  historyFrom: params.historyFrom,
  today: params.today,
  monthlyMonths: params.monthlyMonths || 60,
});

function toBundle(data) {
  return {
    organizationOptionsQuery: empty(data.organizationOptions),
    overview: empty(data.overview),
    period: empty(data.period),
    previousPeriod: empty(data.previousPeriod),
    monthlyTransactions: empty(data.monthlyTransactions),
    todayTransactions: empty(data.todayTransactions),
    recentTransactions: empty(data.recentTransactions),
    performance: empty(data.performance || []),
    refreshedAt: new Date().toISOString(),
    warnings: data.warnings || [],
  };
}

async function loadBundle(params) {
  return toBundle(await companyOrgApi("dashboard", apiParams(params)));
}

/** Instant, synchronous look at what this browser already holds (memory, or sessionStorage after a reload). */
function peekBundle(params) {
  const data = companyOrgApi.peek("dashboard", apiParams(params));
  return data ? toBundle(data) : null;
}

/**
 * Cache-first dashboard loader. A persisted snapshot is painted immediately; snapshots older
 * than 60 seconds are refreshed in the background. Only a genuinely cold cache waits for the
 * first full collection across the three organizations.
 */
export default function useDashboardBundle(params) {
  const key = useMemo(
    () => cacheKey(params),
    [
      params.organizationId,
      params.from,
      params.to,
      params.previousFrom,
      params.previousTo,
      params.historyFrom,
      params.today,
      params.monthlyMonths,
    ],
  );
  const [state, setState] = useState(() => {
    const peeked = peekBundle(params);
    return peeked
      ? { key, data: peeked, loading: false, error: null, refreshing: true }
      : {
          key: null,
          data: null,
          loading: true,
          error: null,
          refreshing: false,
        };
  });
  const [revision, setRevision] = useState(0);
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const refresh = useCallback(async (activeRef, cacheKeyValue) => {
    try {
      let bundle;
      try {
        bundle = await loadBundle(paramsRef.current);
      } catch (firstError) {
        if (firstError?.name !== "AbortError" || !activeRef.current)
          throw firstError;
        bundle = await loadBundle(paramsRef.current);
      }
      if (activeRef.current)
        setState({
          key: cacheKeyValue,
          data: bundle,
          loading: false,
          error: null,
          refreshing: false,
        });
      warmOtherWindows(paramsRef.current);
      await savePersistent([cacheKeyValue, lastKey(paramsRef.current)], bundle);
      return bundle;
    } catch (error) {
      if (activeRef.current)
        setState((previous) =>
          previous.data
            ? {
                ...previous,
                key: cacheKeyValue,
                loading: false,
                refreshing: false,
              }
            : {
                key: cacheKeyValue,
                data: null,
                loading: false,
                error: error?.message || "Unable to load dashboard.",
                refreshing: false,
              },
        );
      throw error;
    }
  }, []);

  useEffect(() => {
    const activeRef = { current: true };
    const run = async () => {
      if (revision === 0) {
        // 1) Already in this browser (came back to the page, or refreshed the tab): paint it now and
        //    just refresh behind it. No server round trip before anything shows.
        const local = peekBundle(paramsRef.current);
        if (local) {
          setState({
            key,
            data: local,
            loading: false,
            error: null,
            refreshing: true,
          });
          void refresh(activeRef, key).catch(() => {});
          return;
        }
        // 2) Not in this browser: use the shared central cache. Ask for today's exact entry and the
        //    latest snapshot together so there is only one wait.
        try {
          const lk = lastKey(paramsRef.current);
          const [cached, last] = await Promise.all([
            readPersistentCache(key),
            lk
              ? readPersistentCache(lk).catch(() => null)
              : Promise.resolve(null),
          ]);
          if (!activeRef.current) return;
          if (cached?.payload) {
            setState({
              key,
              data: cached.payload,
              loading: false,
              error: null,
              refreshing: Boolean(cached.stale),
            });
            const age = cached.refreshedAt
              ? Date.now() - new Date(cached.refreshedAt).getTime()
              : Infinity;
            if (cached.stale || age >= freshForMs) {
              void refresh(activeRef, key).catch(() => {});
            }
            return;
          }
          if (last?.payload) {
            // First visit of a new day (or a new filter): show the previous snapshot while today's loads.
            setState({
              key,
              data: { ...last.payload, fromPreviousSnapshot: true },
              loading: false,
              error: null,
              refreshing: true,
            });
            void refresh(activeRef, key).catch(() => {});
            return;
          }
        } catch (cacheError) {
          // A missing/unmigrated cache table is non-fatal; the dashboard falls back to live reads.
          console.warn(
            "Persistent dashboard cache unavailable; loading live data:",
            cacheError?.message,
          );
        }
      }
      setState((previous) => ({
        ...previous,
        key,
        loading: !previous.data,
        refreshing: Boolean(previous.data),
        error: null,
      }));
      try {
        await refresh(activeRef, key);
      } catch {
        /* state carries the user-facing error */
      }
    };
    void run();
    return () => {
      activeRef.current = false;
      // Leaving the page or changing a filter: stop waiting on slow requests so the next click is not queued behind them.
      stopWarming();
      abortDashboardRequests();
    };
  }, [key, revision, refresh]);

  const reload = useCallback(() => setRevision((value) => value + 1), []);
  const stale = state.key !== key;
  return {
    data: stale ? null : state.data,
    loading: stale ? true : state.loading,
    refreshing: stale ? false : state.refreshing,
    error: stale ? null : state.error,
    reload,
  };
}
