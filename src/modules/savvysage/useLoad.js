import { useCallback, useEffect, useRef, useState } from 'react'

// Loads data for a key; a new key (or reload) refetches, and a slow old reply
// never replaces a newer one. A null key loads nothing.
export function useLoad(fetcher, key) {
  const [state, setState] = useState({ key: undefined, data: null, error: null })
  const [tick, setTick] = useState(0)
  const latest = useRef(fetcher)
  useEffect(() => { latest.current = fetcher })
  useEffect(() => {
    if (key === null) return
    let live = true
    latest.current().then(
      data => { if (live) setState({ key, data, error: null }) },
      err => { if (live) setState({ key, data: null, error: err.message || 'Could not load' }) },
    )
    return () => { live = false }
  }, [key, tick])
  const current = state.key === key
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: key !== null && !current,
    reload: useCallback(() => setTick(t => t + 1), []),
  }
}
