import { useCallback, useEffect, useState } from 'react'
import { dbMessage } from '../lib/db'

// Runs an async loader and tracks { data, loading, error }. Re-runs when `deps` change or reload() is called.
// While the inputs have changed but the new answer hasn't arrived, `loading` is already true
// (so a screen never briefly shows an old or empty result for the new inputs).
export default function useQuery(loader, deps = []) {
  const [tick, setTick] = useState(0)
  const key = `${JSON.stringify(deps)}#${tick}`
  const [state, setState] = useState({ key: null, data: null, loading: true, error: null })

  useEffect(() => {
    let cancelled = false
    setState((s) => ({ ...s, key, loading: true, error: null }))
    Promise.resolve().then(loader)
      .then((data) => { if (!cancelled) setState({ key, data, loading: false, error: null }) })
      .catch((e) => { if (!cancelled) setState({ key, data: null, loading: false, error: dbMessage(e) }) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  const stale = state.key !== key
  return { data: state.data, loading: state.loading || stale, error: stale ? null : state.error, reload }
}
