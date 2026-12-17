import { useCallback, useEffect, useState } from 'react'
import { fetchChecklist } from './services/fleetService'
import { DEFAULT_CHECKLIST } from './fleet'

// The weekly check's questions (every item, hidden ones included).
// Until they load, and if they can't be read, the original list is used.
export default function useChecklist() {
  const [state, setState] = useState({ items: DEFAULT_CHECKLIST, loaded: false, error: '' })

  const reload = useCallback(() => {
    return fetchChecklist()
      .then(items => setState({ items, loaded: true, error: '' }))
      .catch(err => setState(s => ({ ...s, loaded: true, error: err.message || 'Could not load the checklist.' })))
  }, [])

  useEffect(() => { reload() }, [reload])

  return { ...state, reload }
}
