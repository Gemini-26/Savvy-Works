import { Outlet, NavLink } from 'react-router-dom'
import { LayoutDashboard, Truck, Building2, Users, Wrench, User, LogOut, ListChecks, Clock } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import NotificationBell from '../../../shared/components/NotificationBell'
import RefreshButton from '../../../shared/components/RefreshButton'
import Avatar from '../../../shared/components/Avatar'
import { forgetThisDevice } from '../../../shared/services/pushService'
import { HOLDINGS } from '../../../shared/division'
import HoldingsClockButton from './HoldingsClockButton'
import PolicyReminder from '../../policies/components/PolicyReminder'

const NAV = [
  { to: '/',         label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/trailers', label: 'Trailers',  icon: Truck },
  { to: '/clients',  label: 'Clients',   icon: Building2 },
  { to: '/staff',    label: 'My staff',  icon: Users },
  // Computer sidebar only: on a phone it's the "Clock times" button on My staff.
  { to: '/times',    label: 'Clock times', icon: Clock, sidebarOnly: true },
  { to: '/repairs',  label: 'Repairs',   icon: Wrench },
  // Computer sidebar only (the phone bar is full): on a phone it's the
  // "Checklist" button on the Trailers page.
  { to: '/checklist', label: 'Checklist', icon: ListChecks, sidebarOnly: true },
  { to: '/profile',  label: 'Profile',   icon: User },
]

function AdminTag() {
  return (
    <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider" style={{ background: HOLDINGS.blue, color: '#ffffff' }}>
      Holdings Admin
    </span>
  )
}

// The Savvy Holdings manager's app (a Holdings person with the admin role).
// Different from the drivers' app: a black sidebar on a computer, a bottom
// bar on a phone, and the fleet register, clients and repairs.
export default function HoldingsAdminLayout({ profile }) {
  async function handleLogout() {
    await forgetThisDevice()
    await supabase.auth.signOut()
  }

  return (
    <div className="min-h-screen lg:flex" style={{ background: '#f5f5f5' }}>
      {/* Sidebar (computer) */}
      <aside
        className="hidden lg:flex lg:flex-col w-64 shrink-0 sticky top-0 h-screen"
        style={{ background: HOLDINGS.black, borderRight: `3px solid ${HOLDINGS.blue}` }}
      >
        <div className="p-5 space-y-3">
          <div className="rounded-xl overflow-hidden flex items-center justify-center py-2" style={{ background: '#ffffff' }}>
            <img src={HOLDINGS.logo} alt="Savvy Holdings Group" style={{ width: 120, height: 'auto' }} />
          </div>
          <AdminTag />
        </div>
        <nav className="flex-1 px-3 space-y-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors"
              style={({ isActive }) => (isActive
                ? { background: HOLDINGS.blue, color: '#ffffff' }
                : { color: 'rgba(255,255,255,0.7)' })}
            >
              <Icon size={18} /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="p-4 border-t flex items-center gap-3" style={{ borderColor: '#1f1f1f' }}>
          <Avatar name={profile?.full_name} color={HOLDINGS.blue} url={profile?.avatar_url} size={36} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold truncate" style={{ color: '#ffffff' }}>{profile?.full_name}</p>
            <p className="text-[11px]" style={{ color: 'rgba(255,255,255,0.5)' }}>Manager</p>
          </div>
          <button onClick={handleLogout} className="p-2 rounded-full" style={{ color: 'rgba(255,255,255,0.7)' }} aria-label="Log out" title="Log out">
            <LogOut size={18} />
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Top bar */}
        <header
          className="sticky top-0 z-10 px-4 py-2.5 pt-safe-3 flex items-center justify-between gap-3 lg:pt-2.5"
          style={{ background: HOLDINGS.black, borderBottom: `3px solid ${HOLDINGS.blue}` }}
        >
          <div className="flex items-center gap-3 min-w-0 lg:hidden">
            <span className="shrink-0 rounded-lg overflow-hidden flex items-center justify-center" style={{ background: '#ffffff', width: 44, height: 36 }}>
              <img src={HOLDINGS.logo} alt="" style={{ width: 40, height: 'auto' }} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-black tracking-wide uppercase truncate" style={{ color: '#ffffff' }}>Savvy Holdings</span>
              <AdminTag />
            </span>
          </div>
          <p className="hidden lg:block text-sm font-semibold" style={{ color: 'rgba(255,255,255,0.75)' }}>
            Fleet management
          </p>
          <div className="flex items-center rounded-full px-1" style={{ background: '#ffffff' }}>
            <RefreshButton />
            <NotificationBell />
            <button onClick={handleLogout} className="lg:hidden p-2 rounded-full text-gray-500 hover:bg-gray-100" aria-label="Log out" title="Log out">
              <LogOut size={18} />
            </button>
          </div>
        </header>

        <main className="flex-1 pb-safe-24 lg:pb-8 [--holdings-bottom:68px] lg:[--holdings-bottom:16px]">
          <div className="max-w-6xl mx-auto">
            <PolicyReminder profile={profile} tone="holdings" className="mx-4 mt-4 lg:mx-8 lg:mt-6" />
            <Outlet />
          </div>
        </main>
      </div>

      {/* Bottom bar (phone) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-10 flex pb-safe-2" style={{ background: HOLDINGS.black, borderTop: '1px solid #1f2937' }}>
        {NAV.filter(n => !n.sidebarOnly).map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className="flex-1 flex flex-col items-center justify-center gap-0.5 py-3 min-h-[56px] text-[11px] font-medium"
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
