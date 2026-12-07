import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { LogOut, KeyRound, FolderOpen, ChevronRight, Mail, Phone } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { requestPasswordChange, fetchPendingPasswordRequest } from '../../users/services/profileService'
import AvatarUploader from '../../../shared/components/AvatarUploader'
import PolicyCard from '../../policies/components/PolicyCard'
import { forgetThisDevice } from '../../../shared/services/pushService'
import DivisionBadge from '../../../shared/components/DivisionBadge'
import { HOLDINGS } from '../../../shared/division'

// Profile screen of the Savvy Holdings app: photo, details, documents,
// policies, password request and sign out. The colour theme is fixed for
// Holdings, so there is no theme picker here.
export default function HoldingsProfilePage({ profile }) {
  const [pendingRequest, setPendingRequest] = useState(null)
  const [requesting, setRequesting] = useState(false)

  useEffect(() => {
    fetchPendingPasswordRequest(profile.id).then(setPendingRequest).catch(() => {})
  }, [profile.id])

  async function handleRequestPassword() {
    setRequesting(true)
    try {
      await requestPasswordChange(profile.id)
      setPendingRequest({ requested_at: new Date().toISOString() })
    } finally {
      setRequesting(false)
    }
  }

  async function handleLogout() {
    await forgetThisDevice()
    await supabase.auth.signOut()
  }

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold text-gray-900">Profile</h1>
        <DivisionBadge division="holdings" />
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="h-2" style={{ background: HOLDINGS.blue }} />
        <div className="p-4 space-y-3">
          <AvatarUploader profile={{ ...profile, color: HOLDINGS.blue }} size={64}>
            <p className="text-sm font-bold text-gray-900">{profile?.full_name}</p>
            <p className="text-xs text-gray-500">{profile?.role === 'admin' ? 'Manager' : 'Driver'} · Savvy Holdings Group</p>
          </AvatarUploader>
          <div className="text-sm text-gray-700 space-y-1.5 pt-3 border-t border-gray-100">
            {profile?.email && <p className="flex items-center gap-2"><Mail size={14} className="text-gray-400" />{profile.email}</p>}
            {profile?.phone && <p className="flex items-center gap-2"><Phone size={14} className="text-gray-400" />{profile.phone}</p>}
          </div>
        </div>
      </div>

      <Link
        to="/profile/documents"
        className="bg-white rounded-2xl border border-gray-200 p-4 flex items-center gap-3 active:bg-gray-50"
      >
        <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: HOLDINGS.black, color: HOLDINGS.blue }}>
          <FolderOpen size={20} />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-gray-900">My Documents</p>
          <p className="text-xs text-gray-500">ID, driver's licence, photos and videos</p>
        </div>
        <ChevronRight size={16} className="text-gray-400 shrink-0" />
      </Link>

      <PolicyCard profile={profile} className="p-4" />

      {pendingRequest ? (
        <div className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-medium bg-white border border-gray-200 text-gray-500">
          <KeyRound size={16} /> Password change requested
        </div>
      ) : (
        <button
          onClick={handleRequestPassword}
          disabled={requesting}
          className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold bg-white border border-gray-300 text-gray-900 hover:bg-gray-50 disabled:opacity-50"
        >
          <KeyRound size={16} /> {requesting ? 'Requesting…' : 'Request Password Change'}
        </button>
      )}

      <button
        onClick={handleLogout}
        className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold"
        style={{ background: HOLDINGS.black, color: '#ffffff' }}
      >
        <LogOut size={16} /> Sign out
      </button>
    </div>
  )
}
