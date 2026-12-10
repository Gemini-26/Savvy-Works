import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { fetchSameNameCasuals, makeCasualTeamMember } from '../services/teamMembersService'
import { formatDate } from '../../../shared/utils/formatDate'

const inputCls = 'w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'

// Turns a casual into a regular team member: active, on Active Team Members,
// and ready for "Create Log-in". A casual gets a new record each time they are
// clocked in by name, so their other casual records with the same name are
// offered (ticked) to be folded in, bringing their clock-ins and on-site hours.
export default function MakeTeamMemberModal({ member, onClose, onDone }) {
  const [fullName, setFullName] = useState((member.full_name || '').trim())
  const [roleTitle, setRoleTitle] = useState(member.role_title || 'Labourer')
  const [phone, setPhone] = useState(member.phone || '')
  const [others, setOthers] = useState(null)
  const [merge, setMerge] = useState(() => new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    fetchSameNameCasuals(member)
      .then(rows => { setOthers(rows); setMerge(new Set(rows.map(r => r.id))) })
      .catch(() => setOthers([]))
  }, [member])

  function toggle(id) {
    setMerge(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!fullName.trim()) return setError('A name is required.')
    setSaving(true)
    setError(null)
    try {
      const result = await makeCasualTeamMember(member, {
        full_name: fullName, role_title: roleTitle, phone, mergeIds: [...merge],
      })
      onDone(result)
    } catch (err) {
      setError(err.message || 'Could not make them a team member')
      setSaving(false)
    }
  }

  const picked = (others || []).filter(r => merge.has(r.id))
  const pickedClockIns = picked.reduce((n, r) => n + r.clockIns, 0)
  const pickedOnSite = picked.reduce((n, r) => n + r.onSite, 0)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <form onSubmit={handleSubmit} onClick={e => e.stopPropagation()}
        className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 shrink-0">
          <div>
            <h2 className="font-semibold text-gray-900">Make team member</h2>
            <p className="text-xs text-gray-500 mt-0.5">{member.full_name} · Casual</p>
          </div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4 overflow-y-auto">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Full name<span className="text-red-500 ml-0.5">*</span></label>
            <input value={fullName} onChange={e => setFullName(e.target.value)} className={inputCls} autoFocus />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Role / Trade</label>
              <input value={roleTitle} onChange={e => setRoleTitle(e.target.value)} placeholder="Labourer" className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Phone</label>
              <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="082 000 0000" className={inputCls} />
            </div>
          </div>

          {others === null ? (
            <p className="text-xs text-gray-400">Looking for their other casual records…</p>
          ) : others.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-gray-600 mb-1">
                Other casual records named “{member.full_name?.trim()}”
              </p>
              <p className="text-[11px] text-gray-500 mb-2">
                A new record is made each time a casual is clocked in by name. Ticked ones are folded into this team member, with their clock-ins and on-site hours. Untick anyone who is a different person.
              </p>
              <div className="border border-gray-200 rounded-lg divide-y divide-gray-100 max-h-48 overflow-y-auto">
                {others.map(r => (
                  <label key={r.id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-gray-50">
                    <input type="checkbox" checked={merge.has(r.id)} onChange={() => toggle(r.id)} className="rounded border-gray-300" />
                    <span className="flex-1 text-gray-700">Added {formatDate(r.created_at)}</span>
                    <span className="text-xs text-gray-500">{r.clockIns} clock-in{r.clockIns === 1 ? '' : 's'} · {r.onSite} on-site</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <p className="text-xs text-gray-500 bg-blue-50 border border-blue-100 rounded-lg px-3 py-2">
            {fullName.trim() || 'They'} will be on Active Team Members (no “Casual” tag), ready for Create Log-in.
            {picked.length > 0 && ` ${picked.length} other record${picked.length === 1 ? '' : 's'} (${pickedClockIns} clock-in${pickedClockIns === 1 ? '' : 's'}, ${pickedOnSite} on-site) will be folded in.`}
          </p>

          {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg">{error}</div>}
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100 shrink-0">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 rounded-lg">Cancel</button>
          <button type="submit" disabled={saving || others === null}
            className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50">
            {saving ? 'Saving…' : 'Make team member'}
          </button>
        </div>
      </form>
    </div>
  )
}
