import { useState, useEffect, useMemo } from 'react'
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import {
  Briefcase, ChevronDown, LogOut, Menu, X, BookOpen, MessageSquare,
  Handshake, User, Users, LayoutDashboard, Palette, PenLine,
} from 'lucide-react'
import NotificationBell from '../shared/components/NotificationBell'
import RefreshButton from '../shared/components/RefreshButton'
import { forgetThisDevice } from '../shared/services/pushService'
import ThemePicker from '../shared/components/ThemePicker'
import ClockBubble from '../shared/components/ClockBubble'
import DivisionBadge from '../shared/components/DivisionBadge'
import PolicyReminder from '../modules/policies/components/PolicyReminder'
import { usePolicyProgress } from '../modules/policies/hooks/usePolicyProgress'
import { useCurrentUser } from '../hooks/useCurrentUser'
import Avatar from '../shared/components/Avatar'
import { useSettingsState } from '../modules/settings/settingsStore'
import { visibleNav } from '../modules/settings/access'
import { useTheme } from '../shared/hooks/useTheme'

// The menu itself lives in shared/constants/navigation.js; General Settings ›
// Page Access decides which of it each person sees (visibleNav).

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
function allPaths(item) {
  if (item.children) return item.children.map(c => c.path)
  if (item.sections) return item.sections.flatMap(s => s.items.map(i => i.path))
  return []
}

// ─────────────────────────────────────────────────────────────────────────────
// Dropdown panel — fixed-position so it's never clipped by parent overflow
// ─────────────────────────────────────────────────────────────────────────────
function Dropdown({ item, pos, onClose }) {
  const isSectioned = !!item.sections
  const colCount    = isSectioned ? Math.min(item.sections.length, 2) : 1
  const width       = colCount === 1 ? 208 : 448
  const left        = Math.min(pos.left, window.innerWidth - width - 12)

  return (
    <div
      onPointerDown={e => e.stopPropagation()}
      style={{ position: 'fixed', top: pos.top, left, width, zIndex: 9999 }}
      className="bg-white border border-gray-200 rounded-xl shadow-xl py-2"
    >
      {isSectioned ? (
        <div className={`grid gap-x-1 px-2 ${colCount === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {item.sections.map(section => (
            <div key={section.heading} className="mb-1">
              <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest px-2 pt-2 pb-1">
                {section.heading}
              </div>
              {section.items.map(child => (
                <NavLink
                  key={child.path}
                  to={child.path}
                  onClick={onClose}
                  className={({ isActive }) =>
                    `block px-3 py-1.5 text-sm rounded-lg transition-colors
                     ${isActive ? 'bg-blue-50 text-blue-700 font-medium' : 'text-gray-700 hover:bg-gray-50 hover:text-gray-900'}`
                  }
                >
                  {child.label}
                </NavLink>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="px-1">
          {item.children.map(child => (
            <NavLink
              key={child.path}
              to={child.path}
              onClick={onClose}
              className={({ isActive }) =>
                `block px-3 py-2 text-sm rounded-lg transition-colors
                 ${isActive ? 'bg-blue-50 text-blue-700 font-medium' : 'text-gray-700 hover:bg-gray-50 hover:text-gray-900'}`
              }
            >
              {child.label}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Layout
// ─────────────────────────────────────────────────────────────────────────────
export default function Layout() {
  const [openMenu,    setOpenMenu]    = useState(null)
  const [dropdownPos, setDropdownPos] = useState({ top: 0, left: 0 })
  const [mobileOpen,  setMobileOpen]  = useState(false)
  const [userOpen,    setUserOpen]    = useState(false)
  const [userPos,     setUserPos]     = useState({ top: 0, left: 0 })

  const navigate = useNavigate()
  const location = useLocation()
  const { profile } = useCurrentUser()
  const policies = usePolicyProgress(profile)
  const { settings, profile: accessProfile, unfinished } = useSettingsState()
  const NAV = useMemo(() => visibleNav(settings, accessProfile, unfinished), [settings, accessProfile, unfinished])
  const brand = settings.branding
  const { locked: themeLocked } = useTheme()

  // Close everything on route change
  useEffect(() => {
    setOpenMenu(null)
    setMobileOpen(false)
    setUserOpen(false)
  }, [location.pathname])

  // Clicking anywhere outside closes all dropdowns
  useEffect(() => {
    function close() { setOpenMenu(null); setUserOpen(false) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])

  function openNavMenu(label, e) {
    e.stopPropagation()
    if (openMenu === label) { setOpenMenu(null); return }
    const rect = e.currentTarget.getBoundingClientRect()
    setDropdownPos({ top: rect.bottom + 4, left: rect.left })
    setOpenMenu(label)
    setUserOpen(false)
  }

  function openUserMenu(e) {
    e.stopPropagation()
    const rect = e.currentTarget.getBoundingClientRect()
    // right-align the 224px panel to the button's right edge
    setUserPos({ top: rect.bottom + 4, left: rect.right - 224 })
    setUserOpen(o => !o)
    setOpenMenu(null)
  }

  async function handleLogout() {
    await forgetThisDevice()
    await supabase.auth.signOut()
    navigate('/login')
  }

  const activeItem = openMenu ? NAV.find(n => n.label === openMenu) : null

  return (
    <div className="min-h-screen plumbing-fade flex flex-col">

      {/* ══════════════════════════════════════════════════════════
          STICKY HEADER
      ══════════════════════════════════════════════════════════ */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-40">

        {/* Row 1 — brand + utility toolbar */}
        <div className="flex items-center h-14 px-4 gap-3">

          {/* Logo */}
          <NavLink to="/" className="flex items-center gap-2.5 flex-shrink-0 mr-3">
            <div style={{ width:40, height:40, background:brand.badgeColor, borderRadius:6, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
              <span style={{ color:'#fff', fontWeight:900, fontSize:20, fontFamily:'Arial,sans-serif', lineHeight:1 }}>{brand.badgeLetter}</span>
            </div>
            <div className="hidden md:block leading-tight">
              <div className="font-black text-sm text-gray-900 tracking-tight uppercase">{brand.title}</div>
              {brand.subtitle && <div className="text-[10px] text-gray-500 font-semibold tracking-widest uppercase">{brand.subtitle}</div>}
            </div>
          </NavLink>

          {/* Which app this is (Plumbing / Holdings). */}
          <DivisionBadge division="plumbing" />

          {/* Mobile hamburger */}
          <button
            onClick={() => setMobileOpen(o => !o)}
            className="lg:hidden p-1.5 rounded-md hover:bg-gray-100 text-gray-600 transition-colors"
          >
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>

          {/* Right utility */}
          <div className="ml-auto flex items-center gap-1">
            {brand.showDiary && <NavLink to="/diary" className={({ isActive }) =>
              `hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors
               ${isActive ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-100'}`}>
              <BookOpen size={14}/><span>My Diary</span>
            </NavLink>}
            {brand.showCrm && <NavLink to="/crm" className={({ isActive }) =>
              `hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors
               ${isActive ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-100'}`}>
              <Users size={14}/><span>CRM</span>
            </NavLink>}
            {brand.showMessages && <button className="p-2 rounded-md text-gray-500 hover:bg-gray-100 transition-colors"><MessageSquare size={16}/></button>}
            <RefreshButton className="p-2 rounded-md text-gray-500 hover:bg-gray-100 transition-colors disabled:opacity-60" />
            <NotificationBell />
            {brand.showPartners && <NavLink to="/partners" className={({ isActive }) =>
              `hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors
               ${isActive ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-100'}`}>
              <Handshake size={14}/><span>Partners</span>
            </NavLink>}
            <div className="w-px h-6 bg-gray-200 mx-1"/>
            <button
              onPointerDown={e => e.stopPropagation()}
              onClick={openUserMenu}
              className="flex items-center gap-1.5 px-2 py-1.5 rounded-md text-gray-600 hover:bg-gray-100 transition-colors"
            >
              <Avatar name={profile?.full_name} color="#2563eb" url={profile?.avatar_url} size={28} />
              <ChevronDown size={12} className={`transition-transform ${userOpen ? 'rotate-180' : ''}`}/>
            </button>
          </div>
        </div>

        {/* Row 2 — main nav (desktop only) */}
        <nav className="hidden lg:flex items-center px-4 border-t border-gray-100">
          <NavLink to="/" end className={({ isActive }) =>
            `flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold flex-shrink-0 border-b-2 transition-colors mr-1
             ${isActive ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300'}`}>
            <LayoutDashboard size={13}/>Dashboard
          </NavLink>

          {NAV.map(item => {
            const Icon     = item.icon
            const isOpen   = openMenu === item.label
            const isActive = allPaths(item).some(p => location.pathname.startsWith(p))
            return (
              <button
                key={item.label}
                onPointerDown={e => e.stopPropagation()}
                onClick={e => openNavMenu(item.label, e)}
                className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold flex-shrink-0 border-b-2 transition-colors
                  ${isActive || isOpen
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300'}`}
              >
                <Icon size={14} className={isActive || isOpen ? 'text-blue-600' : item.color}/>
                <span>{item.label}</span>
                <ChevronDown size={11} className={`transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`}/>
              </button>
            )
          })}
        </nav>

        {/* Mobile nav */}
        {mobileOpen && (
          <div className="lg:hidden border-t border-gray-100 bg-white px-4 py-4 max-h-[80vh] overflow-y-auto">
            <NavLink to="/" end className={({ isActive }) =>
              `flex items-center gap-2 px-3 py-2 rounded-lg text-sm mb-3 font-semibold
               ${isActive ? 'bg-blue-50 text-blue-700' : 'text-gray-700 hover:bg-gray-50'}`}>
              <LayoutDashboard size={15}/> Dashboard
            </NavLink>
            <div className="grid grid-cols-2 gap-x-6 gap-y-4">
              {NAV.map(item => {
                const Icon = item.icon
                const all  = item.children ?? item.sections?.flatMap(s => s.items) ?? []
                return (
                  <div key={item.label}>
                    <div className="flex items-center gap-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1.5 px-1">
                      <Icon size={11} className={item.color}/>{item.label}
                    </div>
                    {all.map(child => (
                      <NavLink key={child.path} to={child.path}
                        className={({ isActive }) =>
                          `block pl-3 pr-2 py-1.5 text-sm rounded-lg mb-0.5 transition-colors
                           ${isActive ? 'bg-blue-50 text-blue-700 font-medium' : 'text-gray-600 hover:bg-gray-50'}`
                        }>{child.label}</NavLink>
                    ))}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </header>

      {/* Page content */}
      <main className="flex-1 p-4 md:p-6 max-w-screen-2xl mx-auto w-full">
        <PolicyReminder profile={profile} className="mb-4" />
        <Outlet/>
      </main>

      {/* ══════════════════════════════════════════════════════════
          FIXED DROPDOWNS — outside header, z-9999, never clipped
      ══════════════════════════════════════════════════════════ */}
      {activeItem && (
        <Dropdown item={activeItem} pos={dropdownPos} onClose={() => setOpenMenu(null)}/>
      )}

      {userOpen && (
        <div
          onPointerDown={e => e.stopPropagation()}
          style={{ position:'fixed', top:userPos.top, left:userPos.left, width:224, zIndex:9999 }}
          className="bg-white border border-gray-200 rounded-xl shadow-xl py-1.5"
        >
          <NavLink to="/my-jobs" onClick={() => setUserOpen(false)}
            className="flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 rounded-lg mx-1">
            <Briefcase size={14}/> My Jobs
          </NavLink>
          <NavLink to="/profile" onClick={() => setUserOpen(false)}
            className="flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 rounded-lg mx-1">
            <User size={14}/> My Profile
          </NavLink>
          <NavLink to="/profile/policies" onClick={() => setUserOpen(false)}
            className="flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 rounded-lg mx-1">
            <PenLine size={14}/> Policies &amp; Procedures
            {policies.outstanding > 0 && (
              <span className="ml-auto min-w-5 h-5 px-1.5 rounded-full bg-red-600 text-white text-[11px] font-bold leading-5 text-center">{policies.outstanding}</span>
            )}
          </NavLink>
          <div className="my-1 border-t border-gray-100"/>
          {!themeLocked && <>
            <div className="flex items-center gap-1.5 px-4 pt-1.5 pb-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-widest">
              <Palette size={11}/> Theme
            </div>
            <ThemePicker variant="menu"/>
            <div className="my-1.5 border-t border-gray-100"/>
          </>}
          <button onClick={handleLogout}
            className="flex items-center gap-2 w-full px-4 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg mx-1">
            <LogOut size={14}/> Log Out
          </button>
        </div>
      )}

      <ClockBubble />
    </div>
  )
}
