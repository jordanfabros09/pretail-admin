import { useCallback, useEffect, useState } from "react";
import { dbMessage } from "../lib/db";
import { isAbortError } from "../lib/orgApiClient";

// Runs an async loader and tracks { data, loading, error }. Re-runs when `deps` change or reload() is called.
// While the inputs have changed but the new answer hasn't arrived, `loading` is already true
// (so a screen never briefly shows an old or empty result for the new inputs).
//
// Optional `options.peek`: a function returning an already-cached answer for the CURRENT inputs
// (or undefined). When there is one, it is shown immediately (loading=false) and the loader still
// runs in the background to refresh it, so screens that were visited recently open instantly.
// `options.enabled === false` skips the loader entirely (data stays null, loading false).
export default function useQuery(loader, deps = [], options = {}) {
  const { peek, enabled = true } = options;
  const [tick, setTick] = useState(0);
  const key = `${JSON.stringify(deps)}#${tick}`;
  const [state, setState] = useState({
    key: null,
    data: null,
    loading: true,
    error: null,
  });

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    const cached = peek ? peek() : undefined;
    if (cached !== undefined)
      setState({ key, data: cached, loading: false, error: null });
    else setState((s) => ({ ...s, key, loading: true, error: null }));
    Promise.resolve()
      .then(loader)
      .then((data) => {
        if (!cancelled) setState({ key, data, loading: false, error: null });
      })
      .catch((e) => {
        if (cancelled || isAbortError(e)) return; // cancelled because the person left the page
        // A failed background refresh must not wipe data that is already on screen.
        if (cached !== undefined)
          setState({ key, data: cached, loading: false, error: null });
        else setState({ key, data: null, loading: false, error: dbMessage(e) });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  // reload() is an explicit "refresh now": it must not be answered from the cache.
  const reload = useCallback(() => setTick((t) => t + 1), []);

  if (!enabled) return { data: null, loading: false, error: null, reload };
  const stale = state.key !== key;
  if (stale && peek) {
    const cached = peek();
    if (cached !== undefined)
      return { data: cached, loading: false, error: null, reload };
  }
  return {
    data: state.data,
    loading: state.loading || stale,
    error: stale ? null : state.error,
    reload,
  };
}
