import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Wrench } from 'lucide-react'
import { fetchToolChecksFor, TOOL_CHECK_LINK } from '../../services/toolCheckService'

// The "My Tool Checks" entry on a person's profile. Only shown once a tool
// check has been done on them.
export default function ToolCheckProfileCard({ profile, className = '' }) {
  const [checks, setChecks] = useState(null)

  useEffect(() => {
    if (!profile?.id) return
    fetchToolChecksFor(profile.id).then(setChecks).catch(() => setChecks(null))
  }, [profile?.id])

  if (!checks?.length) return null
  const toSign = checks.filter(c => !c.technician_signed_at).length

  return (
    <Link to={TOOL_CHECK_LINK} className={`bg-white rounded-xl border border-gray-200 flex items-center gap-3 hover:border-blue-300 transition-colors ${className}`}>
      <Wrench size={20} className={`shrink-0 ${toSign ? 'text-amber-500' : 'text-blue-500'}`} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold text-gray-900">My Tool Checks</p>
        <p className={`text-xs ${toSign ? 'text-amber-600 font-medium' : 'text-gray-500'}`}>
          {toSign ? `${toSign} annexure${toSign === 1 ? '' : 's'} to sign` : `${checks.length} check${checks.length === 1 ? '' : 's'}`}
        </p>
      </div>
      <ChevronRight size={16} className="text-gray-400 shrink-0" />
    </Link>
  )
}
