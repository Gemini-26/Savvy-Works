import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import Layout from '../components/Layout'
import Login from '../pages/Login'
import Dashboard from '../pages/Dashboard'
import Soon from '../shared/components/Soon'
import { generateModuleRoutes, UNFINISHED_PATHS } from './moduleRoutes'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { checkAccess, endDeactivatedSession } from '../services/authService'
import TechnicianLayout from '../modules/technician/components/TechnicianLayout'
import TeamMemberLayout from '../modules/teamMember/components/TeamMemberLayout'
import TeamHomePage from '../modules/teamMember/pages/TeamHomePage'
import TeamHoursPage from '../modules/teamMember/pages/TeamHoursPage'
import TeamJobsPage from '../modules/teamMember/pages/TeamJobsPage'
import MyJobsPage from '../modules/technician/pages/MyJobsPage'
import JobDetailPage from '../modules/technician/pages/JobDetailPage'
import MySchedulePage from '../modules/technician/pages/MySchedulePage'
import ProfilePage from '../modules/technician/pages/ProfilePage'
import MyToolsPage from '../modules/technician/pages/MyToolsPage'
import MyVehiclePage from '../modules/items/pages/MyVehiclePage'
import MyToolChecksPage from '../modules/items/pages/MyToolChecksPage'
import MyProfilePage from '../modules/users/pages/MyProfilePage'
import ProfileDocumentsPage from '../modules/users/pages/ProfileDocumentsPage'
import MyPoliciesPage from '../modules/policies/pages/MyPoliciesPage'
import PolicyReadPage from '../modules/policies/pages/PolicyReadPage'
import PolicySignForTeamMemberPage from '../modules/policies/pages/PolicySignForTeamMemberPage'
import PolicyLinkSignPage from '../modules/policies/pages/PolicyLinkSignPage'
import NoProfileScreen from '../components/NoProfileScreen'
import PageGuard from '../modules/settings/components/PageGuard'
import { useSettingsBootstrap } from '../modules/settings/useSettingsBootstrap'
import { registerUnfinishedPaths, useSettings } from '../modules/settings/settingsStore'
import HoldingsLayout from '../modules/holdings/components/HoldingsLayout'
import HoldingsHomePage from '../modules/holdings/pages/HoldingsHomePage'
import HoldingsProfilePage from '../modules/holdings/pages/HoldingsProfilePage'
import HoldingsJobsPage from '../modules/holdings/pages/HoldingsJobsPage'
import HoldingsAdminLayout from '../modules/holdings/components/HoldingsAdminLayout'
import HoldingsDashboardPage from '../modules/holdings/pages/HoldingsDashboardPage'
import HoldingsRegisterPage from '../modules/holdings/pages/HoldingsRegisterPage'
import HoldingsClientsPage from '../modules/holdings/pages/HoldingsClientsPage'
import HoldingsClientPage from '../modules/holdings/pages/HoldingsClientPage'
import HoldingsStaffPage from '../modules/holdings/pages/HoldingsStaffPage'
import HoldingsTimesPage from '../modules/holdings/pages/HoldingsTimesPage'
import HoldingsRepairsPage from '../modules/holdings/pages/HoldingsRepairsPage'
import HoldingsTrailerPage from '../modules/holdings/pages/HoldingsTrailerPage'
import HoldingsInspectionPage from '../modules/holdings/pages/HoldingsInspectionPage'
import HoldingsCheckDetailPage from '../modules/holdings/pages/HoldingsCheckDetailPage'
import HoldingsChecklistPage from '../modules/holdings/pages/HoldingsChecklistPage'
import { divisionOf, readLoginAttempt, clearLoginAttempt, endWrongDivisionSession, saveLoginTab } from '../shared/division'
import { setForcedTheme } from '../shared/utils/theme'

registerUnfinishedPaths(UNFINISHED_PATHS)

export default function AppRoutes({ session }) {
  const routes = generateModuleRoutes()
  const { profile, loading, failed } = useCurrentUser()
  const settings = useSettings()
  useSettingsBootstrap(session, profile)

  // Someone deactivated while already signed in: the server ends their session
  // (and bans the login), but this tab won't notice until it next talks to the
  // server. Ask again whenever the tab comes back into view and every 5 minutes.
  useEffect(() => {
    if (!session) return undefined
    let stopped = false
    async function recheck() {
      if (document.visibilityState === 'hidden') return
      const result = await checkAccess().catch(() => 'unknown')
      if (stopped) return
      if (result === 'inactive') endDeactivatedSession()
      else if (result === 'revoked') supabase.auth.signOut()
    }
    const timer = setInterval(recheck, 5 * 60 * 1000)
    document.addEventListener('visibilitychange', recheck)
    return () => {
      stopped = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', recheck)
    }
  }, [session])

  // Deactivated: don't render the app at all, just end the session. The login
  // page then shows why (see DEACTIVATED_FLAG).
  useEffect(() => {
    if (session && profile && profile.is_active === false) endDeactivatedSession()
  }, [session, profile])

  // Divisions (src/shared/division.js). Signed in through the other division's
  // login tab: sign straight back out, and the login page explains. Checked
  // once per sign-in; the right tab is remembered for next time.
  const division = profile ? divisionOf(profile) : null
  const loginAttempt = session && profile ? readLoginAttempt() : null
  const wrongTab = !!loginAttempt && loginAttempt !== division
  useEffect(() => {
    if (!loginAttempt) return
    if (wrongTab) endWrongDivisionSession(division)
    else { clearLoginAttempt(); saveLoginTab(division) }
  }, [loginAttempt, wrongTab, division])

  // Holdings is always blue, black and white.
  useEffect(() => {
    if (!session) setForcedTheme(null)
    else if (division) setForcedTheme(division === 'holdings' ? 'holdings' : null)
  }, [session, division])

  if (wrongTab) {
    return (
      <div className="flex items-center justify-center h-screen bg-gray-50">
        <p className="text-sm text-gray-500">Signing you out…</p>
      </div>
    )
  }

  if (session && profile?.is_active === false) {
    return (
      <div className="flex items-center justify-center h-screen bg-gray-50">
        <p className="text-sm text-gray-500">Signing you out…</p>
      </div>
    )
  }

  if (session && loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-gray-50">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    )
  }

  // Signed in, but the login has no staff profile: every company table would
  // come back empty, so say why instead of rendering the app with no data.
  if (session && !profile) {
    return <NoProfileScreen email={session.user?.email} failed={failed} />
  }

  // Team members (a log-in, but used to be a team member: assistants,
  // labourers, painters, plumbers, tilers) get their own, simpler view.
  // An admin always gets the Admin view.
  // Savvy Holdings people get the Holdings app: the manager's version for
  // admins, the drivers' version for everyone else.
  const isHoldings = session && division === 'holdings'
  const isHoldingsManager = isHoldings && profile?.role === 'admin'
  // Shared by both Holdings apps (fragments of <Route>s, not components).
  const holdingsTrailerRoutes = [
    <Route key="t" path="trailers/:id" element={<HoldingsTrailerPage profile={profile} />} />,
    <Route key="tc" path="trailers/:id/check" element={<HoldingsInspectionPage profile={profile} />} />,
    <Route key="td" path="trailers/:id/checks/:checkId" element={<HoldingsCheckDetailPage profile={profile} />} />,
  ]
  const holdingsProfileRoutes = [
    <Route key="p" path="profile" element={<HoldingsProfilePage profile={profile} />} />,
    <Route key="pd" path="profile/documents" element={<ProfileDocumentsPage profile={profile} />} />,
    <Route key="pp" path="profile/policies" element={<MyPoliciesPage profile={profile} />} />,
    <Route key="ppi" path="profile/policies/:id" element={<PolicyReadPage profile={profile} />} />,
  ]
  const isTeamMember = session && !isHoldings && !!profile?.former_team_member_id && profile?.role !== 'admin'
  const isTechnician = session && !isHoldings && profile?.role === 'technician' && !isTeamMember

  return (
    <Router>
      <Routes>
        <Route
          path="/login"
          element={session ? <Navigate to="/" replace /> : <Login />}
        />

        {/* A team member's one-off signing link. Open to anyone who holds the
            link — signed in or not — and deliberately outside both layouts. */}
        <Route path="/sign/:token" element={<PolicyLinkSignPage />} />

        {isHoldings && isHoldingsManager ? (
          // Holdings manager (admin): fleet register, clients, repairs.
          <Route path="/" element={<HoldingsAdminLayout profile={profile} />}>
            <Route index element={<HoldingsDashboardPage profile={profile} />} />
            <Route path="trailers" element={<HoldingsRegisterPage profile={profile} />} />
            <Route path="clients" element={<HoldingsClientsPage profile={profile} />} />
            <Route path="clients/:id" element={<HoldingsClientPage profile={profile} />} />
            <Route path="staff" element={<HoldingsStaffPage profile={profile} />} />
            <Route path="times" element={<HoldingsTimesPage profile={profile} />} />
            <Route path="repairs" element={<HoldingsRepairsPage profile={profile} />} />
            <Route path="checklist" element={<HoldingsChecklistPage />} />
            {holdingsTrailerRoutes}
            {holdingsProfileRoutes}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        ) : isHoldings ? (
          // Holdings drivers: weekly trailer checks.
          <Route path="/" element={<HoldingsLayout profile={profile} />}>
            <Route index element={<HoldingsHomePage profile={profile} />} />
            <Route path="jobs" element={<HoldingsJobsPage profile={profile} />} />
            {holdingsTrailerRoutes}
            {holdingsProfileRoutes}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        ) : isTeamMember ? (
          <Route path="/" element={<TeamMemberLayout profile={profile} />}>
            <Route index element={<TeamHomePage profile={profile} />} />
            <Route path="hours" element={<TeamHoursPage profile={profile} />} />
            <Route path="jobs" element={<TeamJobsPage profile={profile} />} />
            <Route path="profile" element={<ProfilePage profile={profile} detailsOnly />} />
            <Route path="profile/documents" element={<ProfileDocumentsPage profile={profile} />} />
            <Route path="profile/policies" element={<MyPoliciesPage profile={profile} />} />
            <Route path="profile/vehicle" element={<MyVehiclePage profile={profile} />} />
            <Route path="profile/tool-checks" element={<MyToolChecksPage profile={profile} />} />
            <Route path="profile/policies/:id" element={<PolicyReadPage profile={profile} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        ) : isTechnician ? (
          <Route path="/" element={<TechnicianLayout profile={profile} />}>
            <Route index element={<MyJobsPage profile={profile} />} />
            <Route path="jobs/:id" element={<JobDetailPage profile={profile} />} />
            {settings.technicianApp.showSchedule && <Route path="schedule" element={<MySchedulePage profile={profile} />} />}
            {settings.technicianApp.showTools && <Route path="tools" element={<MyToolsPage profile={profile} />} />}
            <Route path="profile" element={<ProfilePage profile={profile} />} />
            <Route path="profile/documents" element={<ProfileDocumentsPage profile={profile} />} />
            <Route path="profile/policies" element={<MyPoliciesPage profile={profile} />} />
            <Route path="profile/vehicle" element={settings.technicianApp.showTools ? <Navigate to="/tools?tab=vehicle" replace /> : <MyVehiclePage profile={profile} />} />
            <Route path="profile/tool-checks" element={settings.technicianApp.showTools ? <Navigate to="/tools?tab=toolcheck" replace /> : <MyToolChecksPage profile={profile} />} />
            <Route path="profile/policies/:id" element={<PolicyReadPage profile={profile} />} />
            <Route path="profile/policies/:id/for/:memberId" element={<PolicySignForTeamMemberPage profile={profile} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        ) : (
          <Route
            path="/"
            element={session ? <Layout /> : <Navigate to="/login" replace />}
          >
            <Route index element={<Dashboard />} />
            <Route path="profile" element={<MyProfilePage profile={profile} />} />
            <Route path="profile/documents" element={<ProfileDocumentsPage profile={profile} />} />
            <Route path="profile/policies" element={<MyPoliciesPage profile={profile} />} />
            <Route path="profile/vehicle" element={<MyVehiclePage profile={profile} />} />
            <Route path="profile/tool-checks" element={<MyToolChecksPage profile={profile} />} />
            <Route path="profile/policies/:id" element={<PolicyReadPage profile={profile} />} />
            <Route path="profile/policies/:id/for/:memberId" element={<PolicySignForTeamMemberPage profile={profile} />} />

            {/* Lets non-technician staff (admins) accept/attend/complete their
                own appointment assignments through the exact same flow a
                technician uses, instead of a separate admin-only shortcut. */}
            <Route path="my-jobs" element={<PageGuard><MyJobsPage profile={profile} basePath="/my-jobs" /></PageGuard>} />
            <Route path="my-jobs/:id" element={<PageGuard><JobDetailPage profile={profile} /></PageGuard>} />

            {routes.map((route) => (
              <Route
                key={route.path}
                path={route.path}
                element={<PageGuard>{route.element}</PageGuard>}
              />
            ))}

            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        )}
      </Routes>
    </Router>
  )
}
