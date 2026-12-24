import { useEffect, useState } from 'react'
import { Clock, Check, ClipboardList } from 'lucide-react'
import { useRefreshOnFocus } from '../../../shared/hooks/useRefreshOnFocus'
import { toDateStr } from '../../../shared/utils/formatDate'
import { fetchMyTasks, setMyTaskDone, entryWhen } from '../services/plannerEntryService'

function dayBadge(task) {
  if (task.is_done) return { label: 'Done', cls: 'bg-green-100 text-green-700' }
  if (new Date(task.end_at) < new Date()) return { label: 'Overdue', cls: 'bg-red-100 text-red-700' }
  if (toDateStr(task.start_at) === toDateStr(new Date())) return { label: 'Today', cls: 'bg-blue-100 text-blue-700' }
  return { label: 'Upcoming', cls: 'bg-gray-100 text-gray-600' }
}

function TaskCard({ task, onToggle }) {
  const [busy,  setBusy]  = useState(false)
  const [error, setError] = useState(null)
  const badge = dayBadge(task)

  async function toggle() {
    setBusy(true)
    setError(null)
    try {
      await onToggle(task)
    } catch (err) {
      setError(err.message || 'Not saved. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <p className={`text-sm font-bold min-w-0 break-words ${task.is_done ? 'text-gray-400 line-through' : 'text-gray-900'}`}>{task.title}</p>
        <span className={`shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full ${badge.cls}`}>{badge.label}</span>
      </div>
      {task.notes && <p className="text-xs text-gray-600 whitespace-pre-line break-words">{task.notes}</p>}
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-1 text-xs text-gray-500"><Clock size={13} className="shrink-0" /> {entryWhen(task)}</span>
        <button
          type="button"
          disabled={busy}
          onClick={toggle}
          aria-label={`${task.is_done ? 'Undo' : 'Done'}: ${task.title}`}
          className={`shrink-0 flex items-center gap-1 text-xs font-semibold px-4 py-2 rounded-lg disabled:opacity-50 ${
            task.is_done ? 'bg-white border border-gray-300 text-gray-600' : 'bg-green-600 text-white'
          }`}
        >
          {task.is_done ? 'Undo' : <><Check size={14} /> Done</>}
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
  )
}

// The signed-in person's own tasks from the Time Planner. Takes no space when
// there are none.
export default function MyTasks({ profileId }) {
  const [tasks, setTasks] = useState([])
  const [error, setError] = useState(null)

  function load() {
    return fetchMyTasks(profileId)
      .then(data => { setTasks(data); setError(null) })
      .catch(err => setError(err.message || 'unknown error'))
  }

  useEffect(() => { load() }, [profileId])
  useRefreshOnFocus(load)

  async function toggle(task) {
    await setMyTaskDone(task.id, !task.is_done)
    await load()
  }

  if (error && tasks.length === 0) return <p className="text-sm text-red-600">Your tasks could not be loaded: {error}</p>
  if (tasks.length === 0) return null

  // Still to do first (oldest on top, so overdue leads), then the done ones.
  const sorted = [...tasks].sort((a, b) => a.is_done - b.is_done || new Date(a.start_at) - new Date(b.start_at))
  const open = tasks.filter(t => !t.is_done).length

  return (
    <section aria-label="My Tasks" className="space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900">
        <ClipboardList size={16} className="text-blue-600" /> My Tasks
        <span className="text-xs font-medium text-gray-500">{open} to do</span>
      </h2>
      {sorted.map(task => <TaskCard key={task.id} task={task} onToggle={toggle} />)}
    </section>
  )
}
