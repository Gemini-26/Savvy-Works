import { Outlet, NavLink } from 'react-router-dom'
import { Home, FolderOpen, Briefcase, User, LogOut } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import NotificationBell from '../../../shared/components/NotificationBell'
import RefreshButton from '../../../shared/components/RefreshButton'
import { forgetThisDevice } from '../../../shared/services/pushService'
import { HOLDINGS } from '../../../shared/division'
import DivisionBadge from '../../../shared/components/DivisionBadge'
import HoldingsClockButton from './HoldingsClockButton'
import PolicyReminder from '../../policies/components/PolicyReminder'

const tabs = [
  { to: '/',                  label: 'Home',      icon: Home, end: true },
  { to: '/jobs',              label: 'Jobs',      icon: Briefcase },
  { to: '/profile/documents', label: 'Documents', icon: FolderOpen },
  { to: '/profile',           label: 'Profile',   icon: User, end: true },
]

// The Savvy Holdings app. Everyone whose profile is in the Holdings division
// gets this instead of the Plumbing app, whatever their role. Blue, black and
// white throughout: the chrome here uses fixed colours, and the pages inside
// get the forced 'holdings' theme (src/themes.css) so shared screens match.
export default function HoldingsLayout({ profile }) {
  async function handleLogout() {
    await forgetThisDevice()
    await supabase.auth.signOut()
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ background: '#f5f5f5' }}>
      <header
        className="sticky top-0 z-10 px-4 py-2.5 pt-safe-3 flex items-center justify-between gap-3"
        style={{ background: HOLDINGS.black, borderBottom: `3px solid ${HOLDINGS.blue}` }}
      >
        <NavLink to="/" className="flex items-center gap-3 min-w-0">
          <span className="shrink-0 rounded-lg overflow-hidden flex items-center justify-center" style={{ background: '#ffffff', width: 44, height: 36 }}>
            <img src={HOLDINGS.logo} alt="" style={{ width: 40, height: 'auto' }} />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-black tracking-wide uppercase truncate" style={{ color: '#ffffff' }}>Savvy Holdings</span>
            <span className="block text-[10px] font-semibold tracking-widest uppercase" style={{ color: HOLDINGS.blue }}>Holdings app</span>
          </span>
        </NavLink>

        <div className="flex items-center gap-2">
          <span className="hidden sm:block"><DivisionBadge division="holdings" onDark /></span>
          <div className="flex items-center rounded-full px-1" style={{ background: '#ffffff' }}>
            <RefreshButton />
            <NotificationBell />
            <button
              onClick={handleLogout}
              className="p-2 rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900"
              aria-label="Log out"
              title="Log out"
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* No overflow here: the window scrolls, so sticky bars (the check's
          Save button) stick to the screen. --holdings-bottom = bottom bar height. */}
      <main className="flex-1 pb-safe-24" style={{ '--holdings-bottom': '68px' }}>
        <div className="max-w-3xl mx-auto">
          {/* Policies & procedures waiting to be signed: on every screen until done. */}
          <PolicyReminder profile={profile} tone="holdings" className="mx-4 mt-4" />
          <Outlet />
        </div>
      </main>

      <nav
        className="fixed bottom-0 inset-x-0 z-10 flex pb-safe-2"
        style={{ background: HOLDINGS.black, borderTop: '1px solid #1f2937' }}
      >
        {tabs.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className="flex-1 flex flex-col items-center justify-center gap-0.5 py-3 min-h-[56px] text-xs font-medium transition-colors"
            style={({ isActive }) => ({ color: isActive ? HOLDINGS.blue : 'rgba(255,255,255,0.6)' })}
          >
            <Icon size={20} />
            {label}
          </NavLink>
        ))}
      </nav>

      <HoldingsClockButton />
    </div>
  )
}
