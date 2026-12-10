import { useEffect, useMemo, useState } from 'react'
import { Users } from 'lucide-react'
import {
  fetchTeamMembers, fetchConvertedTeamMemberIds, createTeamMember, linkTeamMemberToExistingUser,
} from '../services/teamMembersService'

const words = name => (name || '').toLowerCase().split(/[^a-z]+/).filter(w => w.length >= 3)

// For a login that was made separately (New User) for someone who used to be a
// team member or casual: link it to their team member record so they move off
// Active Users onto Team Members, with the Team Member view and their old
// clock-ins. Same end state as "Create Log-in" with the Team Member type.
export default function MoveToTeamMembersCard({ profile, onMoved }) {
  const [open, setOpen] = useState(false)
  const [members, setMembers] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [search, setSearch] = useState('')
  const [choice, setChoice] = useState('')        // team member id, or 'new'
  const [roleTitle, setRoleTitle] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!open || members) return
    Promise.all([fetchTeamMembers(null), fetchConvertedTeamMemberIds()])
      .then(([all, linked]) => setMembers(all.filter(m => !linked.has(m.id))))
      .catch(err => setLoadError(err.message || 'Could not load team members'))
  }, [open, members])

  // Records sharing a name with this person first, then the rest A–Z.
  const list = useMemo(() => {
    if (!members) return []
    const mine = new Set(words(profile.full_name))
    const q = search.trim().toLowerCase()
    return members
      .filter(m => !q || m.full_name?.toLowerCase().includes(q))
      .map(m => ({ ...m, match: words(m.full_name).some(w => mine.has(w)) }))
      .sort((a, b) => (b.match - a.match) || a.full_name.localeCompare(b.full_name))
  }, [members, search, profile.full_name])

  async function handleMove() {
    if (!choice) { setError('Pick their team member record, or make a new one.'); return }
    setSaving(true)
    setError(null)
    try {
      const member = choice === 'new'
        ? await createTeamMember({ full_name: profile.full_name?.trim(), phone: profile.phone, role_title: roleTitle.trim() })
        : members.find(m => m.id === choice)
      await linkTeamMemberToExistingUser(member, profile.id)
      onMoved(member.id)
    } catch (err) {
      setError(err.message || 'Could not move them')
    } finally {
      setSaving(false)
    }
  }

  if (!open) {
    return (
      <section className="mt-8 max-w-2xl rounded-xl border border-gray-200 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-600">
          Was {profile.full_name?.trim() || 'this person'} a team member or casual before getting a log-in?
        </p>
        <button type="button" onClick={() => setOpen(true)}
          className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-blue-300 text-blue-700 hover:bg-blue-50">
          Move to Team Members
        </button>
      </section>
    )
  }

  return (
    <section className="mt-8 max-w-2xl rounded-xl border border-blue-200 bg-blue-50/40 p-4">
      <h2 className="flex items-center gap-2 text-base font-bold text-gray-900"><Users size={18} /> Move to Team Members</h2>
      <p className="text-xs text-gray-600 mt-1">
        They leave Active Users and are listed under Team Members (with a “Has login” tag). Their log-in keeps working,
        but they get the Team Member view and assistant clock-in rules — they see it after Refresh.
        Pick the team member record they had, so their old clock-ins come with them.
      </p>

      {loadError && <p className="text-sm text-red-600 mt-3">{loadError}</p>}
      {!members && !loadError && <p className="text-sm text-gray-400 mt-3">Loading team members…</p>}

      {members && (
        <>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search team members and casuals…"
            className="mt-3 w-full px-3 py-1.5 text-sm border border-gray-300 rounded bg-white focus:outline-none focus:ring-1 focus:ring-blue-500" />
          <div className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-gray-200 bg-white divide-y divide-gray-50">
            {list.map(m => (
              <label key={m.id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-blue-50">
                <input type="radio" name="tm" checked={choice === m.id} onChange={() => setChoice(m.id)} />
                <span className="font-medium text-gray-900">{m.full_name}</span>
                {m.role_title && <span className="text-xs text-gray-500">{m.role_title}</span>}
                {m.is_casual && <span className="text-[10px] font-semibold text-amber-600 bg-amber-50 border border-amber-200 rounded-full px-1.5">Casual</span>}
                {!m.is_active && !m.is_casual && <span className="text-[10px] text-gray-400">inactive</span>}
                {m.match && <span className="ml-auto text-[10px] font-semibold text-blue-600">Same name</span>}
              </label>
            ))}
            {list.length === 0 && <p className="px-3 py-2 text-sm text-gray-400">No team members match.</p>}
          </div>
          <label className="mt-2 flex items-center gap-2 text-sm cursor-pointer">
            <input type="radio" name="tm" checked={choice === 'new'} onChange={() => setChoice('new')} />
            Not on the list — make a new team member record
          </label>
          {choice === 'new' && (
            <input value={roleTitle} onChange={e => setRoleTitle(e.target.value)} placeholder="Job title, e.g. Labourer (optional)"
              className="mt-2 w-full px-3 py-1.5 text-sm border border-gray-300 rounded bg-white focus:outline-none focus:ring-1 focus:ring-blue-500" />
          )}
        </>
      )}

      {error && <p className="text-sm text-red-600 mt-3">{error}</p>}
      <div className="mt-4 flex gap-2">
        <button type="button" onClick={handleMove} disabled={saving || !members}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
          {saving ? 'Moving…' : 'Move to Team Members'}
        </button>
        <button type="button" onClick={() => { setOpen(false); setError(null) }} disabled={saving}
          className="px-4 py-2 rounded-lg text-sm font-semibold text-gray-600 hover:bg-gray-100">
          Cancel
        </button>
      </div>
    </section>
  )
}
