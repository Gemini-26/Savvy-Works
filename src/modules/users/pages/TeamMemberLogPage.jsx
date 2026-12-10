import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Users, Phone, UserCheck } from 'lucide-react'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import { fetchTeamMember, fetchConvertedProfile } from '../services/teamMembersService'
import TeamMemberLogSections from '../components/TeamMemberLogSections'
import MakeTeamMemberModal from '../components/MakeTeamMemberModal'
import { useCurrentUser } from '../../../hooks/useCurrentUser'

// A team member (labourer/helper) has no login. Their record has two parts:
// the clock-ins a technician did for them from the floating clock button
// (their day), and the on-site sessions a technician logged them onto, with
// the hours those add up to (see TeamMemberLogSections).
export default function TeamMemberLogPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { isAdmin } = useCurrentUser()

  const [member, setMember] = useState(null)
  const [nowUser, setNowUser] = useState(null)   // their profile, if they were made a user
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [makingTeam, setMakingTeam] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    fetchTeamMember(id)
      .then(setMember)
      .catch(err => setError(err.message || 'Failed to load team member log'))
      .finally(() => setLoading(false))
    fetchConvertedProfile(id).then(setNowUser).catch(() => {})
  }, [id, reloadKey])

  if (loading) return <PageContainer><p className="text-sm text-gray-400 mt-8">Loading…</p></PageContainer>
  if (error)   return <PageContainer><p className="text-sm text-red-500 mt-8">{error}</p></PageContainer>
  if (!member) return <PageContainer><p className="text-sm text-red-500 mt-8">Team member not found.</p></PageContainer>

  return (
    <PageContainer>

      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center">
            <Users size={20} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">{member.full_name}</h1>
            <p className="text-sm text-gray-500">
              {member.is_casual ? 'Casual' : (member.role_title || 'Team member')} · On-Site Log
              {!member.is_active && !member.is_casual && <span className="text-gray-400"> · Inactive</span>}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {isAdmin && member.is_casual && (
            <button type="button" onClick={() => setMakingTeam(true)}
              className="bg-emerald-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-emerald-700 transition-colors">
              Make team member
            </button>
          )}
          {isAdmin && (
            <button type="button" onClick={() => navigate(`/users/team/${id}/documents`)}
              className="bg-indigo-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-indigo-700 transition-colors">
              📁 Documents
            </button>
          )}
          <button type="button" onClick={() => navigate('/users/team/active')}
            className="bg-blue-500 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-blue-600 transition-colors">
            ← Back
          </button>
        </div>
      </div>

      {nowUser && (
        <button type="button" onClick={() => navigate(`/users/${nowUser.id}`)}
          className="w-full max-w-2xl mb-4 flex items-center gap-2 text-left text-sm bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 hover:bg-emerald-100">
          <UserCheck size={16} className="shrink-0" />
          <span>{member.full_name} is now an active user ({nowUser.role}). This log also shows on their user page — <strong>open it</strong>.</span>
        </button>
      )}

      {member.phone && (
        <p className="flex items-center gap-1.5 text-sm text-gray-600 mb-4">
          <Phone size={13} className="text-gray-400" /> {member.phone}
        </p>
      )}

      <TeamMemberLogSections key={reloadKey} member={member} />

      {makingTeam && (
        <MakeTeamMemberModal
          member={member}
          onClose={() => setMakingTeam(false)}
          onDone={() => { setMakingTeam(false); setReloadKey(k => k + 1) }}
        />
      )}

    </PageContainer>
  )
}
