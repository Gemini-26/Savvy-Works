import { useEffect, useRef, useState } from 'react'
import { Download, Upload, RotateCcw, History } from 'lucide-react'
import { fetchSettingsHistory } from '../settingsStore'
import { DEFAULT_SETTINGS, mergeSettings, pruneDefaults } from '../settingsDefaults'
import { formatDateTime } from '../../../shared/utils/formatDate'
import { FieldRow, Group } from './SettingsControls'

const btn = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-sm font-semibold border border-gray-300 text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50 transition-colors'

// Export / import / history / reset. None of these save on their own — they
// load into the form, and the admin presses Save to make it stick.
export default function BackupPanel({ draft, replaceDraft, readOnly, isAdmin }) {
  const fileRef = useRef(null)
  const [message, setMessage] = useState(null)
  const [history, setHistory] = useState(null)
  const [historyError, setHistoryError] = useState(null)

  useEffect(() => {
    if (!isAdmin) return
    fetchSettingsHistory()
      .then(setHistory)
      .catch(e => setHistoryError(e.message || 'Could not load earlier saves'))
  }, [isAdmin])

  function exportJson() {
    const body = JSON.stringify({ app: 'savvy-works', kind: 'general-settings', exportedAt: new Date().toISOString(), settings: pruneDefaults(draft) }, null, 2)
    const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `savvy-works-settings-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  async function importJson(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      if (file.size > 500_000) throw new Error('That file is too big to be a settings export.')
      const parsed = JSON.parse(await file.text())
      const settings = parsed?.settings ?? parsed
      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('No settings found in that file.')
      replaceDraft(mergeSettings(settings))
      setMessage({ ok: true, text: `Loaded ${file.name}. Check the tabs, then press Save changes.` })
    } catch (err) {
      setMessage({ ok: false, text: err.message || 'Could not read that file.' })
    }
  }

  function resetAll() {
    if (!window.confirm('Put every setting back to its default? Nothing is saved until you press Save changes.')) return
    replaceDraft(mergeSettings(DEFAULT_SETTINGS))
    setMessage({ ok: true, text: 'All settings are back to their defaults in the form. Press Save changes to apply.' })
  }

  return (
    <div className="space-y-5">
      {message && (
        <p className={`rounded-md px-4 py-2.5 text-sm ${message.ok ? 'bg-green-50 text-green-800 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {message.text}
        </p>
      )}

      <Group title="Export & import">
        <FieldRow label="Export settings" help="Downloads everything on these tabs as a .json file — a backup, or a way to copy the setup to another company.">
          <button type="button" onClick={exportJson} className={btn}><Download size={15} /> Export .json</button>
        </FieldRow>
        <FieldRow label="Import settings" help="Loads a file made with Export into the form. Nothing changes until you save.">
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={importJson} />
          <button type="button" disabled={readOnly} onClick={() => fileRef.current?.click()} className={btn}><Upload size={15} /> Import .json</button>
        </FieldRow>
      </Group>

      <Group title="Earlier saves">
        {!isAdmin ? (
          <p className="px-5 py-4 text-sm text-gray-500">Only admins can see earlier saves.</p>
        ) : historyError ? (
          <p className="px-5 py-4 text-sm text-red-600">{historyError}</p>
        ) : history === null ? (
          <p className="px-5 py-4 text-sm text-gray-500">Loading…</p>
        ) : history.length === 0 ? (
          <p className="px-5 py-4 text-sm text-gray-500">No saves yet. Every time you press Save, a copy is kept here (the last 100).</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {history.map((h, i) => (
              <li key={h.id} className="flex items-center gap-3 px-5 py-2.5">
                <History size={14} className="text-gray-400 flex-shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-gray-800">{formatDateTime(h.changed_at)}{i === 0 && <span className="ml-2 text-[10px] font-bold uppercase text-green-700 bg-green-100 rounded px-1.5 py-0.5">Current</span>}</div>
                  <div className="text-xs text-gray-500">by {h.profiles?.full_name ?? 'unknown'}</div>
                </div>
                {i > 0 && (
                  <button type="button" disabled={readOnly} className={btn}
                    onClick={() => {
                      replaceDraft(mergeSettings(h.settings))
                      setMessage({ ok: true, text: `Loaded the save from ${formatDateTime(h.changed_at)}. Press Save changes to go back to it.` })
                    }}>
                    <RotateCcw size={14} /> Load this version
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Group>

      <Group title="Reset">
        <FieldRow label="Reset all settings" help="Every tab back to how the app worked before General Settings existed.">
          <button type="button" disabled={readOnly} onClick={resetAll}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-sm font-semibold border border-red-300 text-red-700 bg-white hover:bg-red-50 disabled:opacity-50">
            <RotateCcw size={15} /> Reset everything
          </button>
        </FieldRow>
      </Group>
    </div>
  )
}
