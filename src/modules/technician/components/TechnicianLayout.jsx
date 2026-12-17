import { Outlet, NavLink } from 'react-router-dom'
import { Briefcase, CalendarDays, User, LogOut, Wrench } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import NotificationBell from '../../../shared/components/NotificationBell'
import RefreshButton from '../../../shared/components/RefreshButton'
import { forgetThisDevice } from '../../../shared/services/pushService'
import ClockBubble from '../../../shared/components/ClockBubble'
import PolicyReminder from '../../policies/components/PolicyReminder'
import Avatar from '../../../shared/components/Avatar'
import DivisionBadge from '../../../shared/components/DivisionBadge'
import { useSettings } from '../../settings/settingsStore'

const tabs = [
  { to: '/', label: 'My Jobs', icon: Briefcase, end: true },
  { to: '/schedule', label: 'Schedule', icon: CalendarDays, setting: 'showSchedule' },
  { to: '/tools', label: 'Tools & Vehicle', icon: Wrench, setting: 'showTools' },
  { to: '/profile', label: 'Profile', icon: User },
]

export default function TechnicianLayout({ profile }) {
  // Schedule / Tools & Vehicle can be switched off in General Settings › Technician App.
  const app = useSettings().technicianApp
  const shownTabs = tabs.filter(t => !t.setting || app[t.setting])

  async function handleLogout() {
    await forgetThisDevice()
    await supabase.auth.signOut()
  }

  return (
    <div className="min-h-screen plumbing-fade flex flex-col">
      {/* pt-safe / pb-safe: room for the phone's status bar and its back /
          home / menu buttons, which the app draws behind (see index.css). */}
      <header className="sticky top-0 z-10 bg-white border-b border-gray-200 px-4 py-3 pt-safe-3 flex items-center justify-between">
        <NavLink to="/profile" className="flex items-center gap-2.5 min-w-0">
          <Avatar name={profile?.full_name} color={profile?.color} url={profile?.avatar_url} size={36} />
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm font-bold text-gray-900 truncate">{profile?.companies?.name || 'SavvyWorks'}</span>
              <DivisionBadge division="plumbing" className="shrink-0" />
            </p>
            <p className="text-xs text-gray-500 truncate">{profile?.full_name}</p>
          </div>
        </NavLink>
        <div className="flex items-center gap-1">
          <RefreshButton />
          <NotificationBell />
          <button
            onClick={handleLogout}
            className="p-2 rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-600"
            aria-label="Log out"
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>

      <main className="flex-1 pb-safe-24 overflow-y-auto">
        <PolicyReminder profile={profile} className="mx-4 mt-4" />
        <Outlet />
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-10 bg-white border-t border-gray-200 flex pb-safe-2" data-clock-avoid>
        {shownTabs.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex-1 flex flex-col items-center justify-center gap-0.5 py-3 min-h-[56px] text-xs font-medium transition-colors ${
                isActive ? 'text-blue-600' : 'text-gray-400'
              }`
            }
          >
            <Icon size={20} />
            {label}
          </NavLink>
        ))}
      </nav>

      <ClockBubble />
    </div>
  )
}
