import { Link } from 'react-router-dom'
import { FolderOpen, Briefcase, User, ChevronRight, Sparkles } from 'lucide-react'
import Avatar from '../../../shared/components/Avatar'
import { HOLDINGS } from '../../../shared/division'
import { MyStaffCard } from '../components/StaffCard'

function greeting(now = new Date()) {
  const h = now.getHours()
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

const LINKS = [
  { to: '/jobs',              icon: Briefcase,  title: 'Jobs',         text: 'Your trailers, customers and checklists' },
  { to: '/profile/documents', icon: FolderOpen, title: 'My Documents', text: "ID, driver's licence, photos and videos" },
  { to: '/profile',           icon: User,       title: 'My Profile',   text: 'Your details, policies and password' },
]

// Home screen of the Savvy Holdings app.
export default function HoldingsHomePage({ profile }) {
  const firstName = profile?.full_name?.trim().split(/\s+/)[0] || 'there'
  const today = new Date().toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

  return (
    <div className="p-4 space-y-4">
      {/* Welcome */}
      <section
        className="rounded-2xl p-5 flex items-center gap-4 overflow-hidden relative"
        style={{ background: `linear-gradient(135deg, ${HOLDINGS.black} 0%, ${HOLDINGS.ink} 60%, #062b3f 100%)` }}
      >
        <div
          aria-hidden
          className="absolute -right-10 -top-10 w-40 h-40 rounded-full"
          style={{ background: HOLDINGS.blue, opacity: 0.18 }}
        />
        <Avatar name={profile?.full_name} color={HOLDINGS.blue} url={profile?.avatar_url} size={56} />
        <div className="min-w-0 relative">
          <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: HOLDINGS.blue }}>{today}</p>
          <h1 className="text-xl font-bold truncate" style={{ color: '#ffffff' }}>{greeting()}, {firstName}</h1>
          <p className="text-sm" style={{ color: 'rgba(255,255,255,0.65)' }}>Welcome to Savvy Holdings Group</p>
        </div>
      </section>

      {/* My week: hours, checks, trailers moved */}
      <MyStaffCard profile={profile} />

      {/* Quick links */}
      <section className="space-y-2">
        <h2 className="px-1 text-xs font-bold uppercase tracking-widest text-gray-500">Your workspace</h2>
        <div className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100 overflow-hidden">
          {LINKS.map(({ to, icon: Icon, title, text }) => (
            <Link key={to} to={to} className="flex items-center gap-3 p-4 hover:bg-gray-50 active:bg-gray-100">
              <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: HOLDINGS.black, color: HOLDINGS.blue }}>
                <Icon size={20} />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold text-gray-900">{title}</span>
                <span className="block text-xs text-gray-500">{text}</span>
              </span>
              <ChevronRight size={16} className="text-gray-400 shrink-0" />
            </Link>
          ))}
        </div>
      </section>

      {/* What's next */}
      <section className="rounded-2xl p-4 flex items-start gap-3" style={{ background: '#ffffff', border: `1px dashed ${HOLDINGS.blue}` }}>
        <Sparkles size={20} className="shrink-0 mt-0.5" style={{ color: HOLDINGS.blue }} />
        <div>
          <p className="text-sm font-bold text-gray-900">More is on the way</p>
          <p className="text-xs text-gray-500">
            Trailer jobs and checklists are being set up. They'll appear under Jobs as soon as they're ready.
          </p>
        </div>
      </section>
    </div>
  )
}
