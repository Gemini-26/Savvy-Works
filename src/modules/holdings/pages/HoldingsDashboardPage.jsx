import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, ShieldAlert, FilePen } from 'lucide-react'
import { fetchTrailers, fetchClients, fetchRecentInspections, fetchChangeLog } from '../services/fleetService'
import ChangeLogList from '../components/ChangeLogList'
import { checkStatus, inspectionProblems, CHECK_EVERY_DAYS, formatDay } from '../fleet'
import { StatCard, Loading, ErrorNote } from '../components/ui'
import { HOLDINGS } from '../../../shared/division'
import { MyStaffCard } from '../components/StaffCard'

function greeting(now = new Date()) {
  const h = now.getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

// The Holdings manager's home: how the fleet is doing at a glance.
export default function HoldingsDashboardPage({ profile }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [toCheck, setToCheck] = useState([])

  // Drivers' changes to trailer / client details the manager hasn't seen.
  const loadChanges = useCallback(() => {
    fetchChangeLog({ toReview: true, limit: 100 }).then(setToCheck).catch(() => {})
  }, [])
  useEffect(() => { loadChanges() }, [loadChanges])

  useEffect(() => {
    Promise.all([fetchTrailers(), fetchClients(), fetchRecentInspections(CHECK_EVERY_DAYS)])
      .then(([trailers, clients, recent]) => setData({ trailers, clients, recent }))
      .catch(err => setError(err.message || 'Could not load the dashboard.'))
  }, [])

  const stats = useMemo(() => {
    if (!data) return null
    const { trailers, clients, recent } = data
    const byStatus = s => trailers.filter(t => t.status === s).length
    const due = trailers.filter(t => checkStatus(t).due)
    const needRepair = trailers.filter(t => inspectionProblems(t.last_present, t.last_condition).length > 0)
    const appChecks = recent.filter(c => !c.imported)
    const perInspector = {}
    for (const c of appChecks) perInspector[c.inspector_name || 'Unknown'] = (perInspector[c.inspector_name || 'Unknown'] || 0) + 1
    const trailersPerClient = {}
    for (const t of trailers) if (t.client_id) trailersPerClient[t.client_id] = (trailersPerClient[t.client_id] || 0) + 1
    const uninsured = clients.filter(c => !c.insured && trailersPerClient[c.id])
    return {
      total: trailers.length,
      deployed: byStatus('deployed'),
      vacant: byStatus('vacant'),
      impound: byStatus('impound'),
      workshop: byStatus('workshop'),
      due: due.length,
      checkedThisWeek: trailers.length - due.length,
      needRepair: needRepair.length,
      unlinked: trailers.filter(t => t.status === 'deployed' && !t.client_id).length,
      clients: clients.length,
      uninsured,
      recent: appChecks.slice(0, 8),
      perInspector: Object.entries(perInspector).sort((a, b) => b[1] - a[1]),
    }
  }, [data])

  const firstName = profile?.full_name?.trim().split(/\s+/)[0] || ''

  return (
    <div className="p-4 lg:p-8 space-y-5">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest" style={{ color: HOLDINGS.blue }}>
          {new Date().toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' })}
        </p>
        <h1 className="text-2xl font-black text-gray-900">{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
        <p className="text-sm text-gray-500">Here's how the trailer fleet is doing.</p>
      </div>

      <div className="max-w-md">
        <MyStaffCard profile={profile} />
      </div>

      {toCheck.length > 0 && (
        <section className="rounded-2xl border-2 bg-white p-4 space-y-3" style={{ borderColor: HOLDINGS.blue }}>
          <div className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: HOLDINGS.blue, color: '#ffffff' }}>
              <FilePen size={18} />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-gray-900">Changes by drivers to check ({toCheck.length})</h2>
              <p className="text-xs text-gray-500">Trailer and client details drivers changed. Already saved; mark each one seen once you've looked.</p>
            </div>
          </div>
          <ChangeLogList entries={toCheck} isManager showWhat onChanged={loadChanges} />
        </section>
      )}

      <ErrorNote>{error}</ErrorNote>
      {!stats && !error && <Loading />}

      {stats && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard dark label="Trailers" value={stats.total} sub={`${stats.deployed} at clients`} to="/trailers" />
            <StatCard label="Check due" value={stats.due} sub={`Not checked in ${CHECK_EVERY_DAYS} days`} to="/trailers?filter=due" />
            <StatCard label="Need repairs" value={stats.needRepair} sub="From their latest check" to="/repairs" />
            <StatCard label="Vacant" value={stats.vacant} sub={`${stats.impound} impounded · ${stats.workshop} in workshop`} to="/trailers?filter=vacant" />
          </div>

          {/* Weekly progress */}
          <section className="bg-white rounded-2xl border border-gray-200 p-4 space-y-2">
            <div className="flex items-end justify-between">
              <h2 className="text-sm font-bold text-gray-900">Checked in the last {CHECK_EVERY_DAYS} days</h2>
              <p className="text-sm font-black text-gray-900">{stats.checkedThisWeek} / {stats.total}</p>
            </div>
            <div className="h-3 rounded-full bg-gray-100 overflow-hidden">
              <div className="h-full rounded-full" style={{ width: `${stats.total ? (stats.checkedThisWeek / stats.total) * 100 : 0}%`, background: HOLDINGS.blue }} />
            </div>
            {stats.perInspector.length > 0 && (
              <p className="text-xs text-gray-500">
                {stats.perInspector.map(([name, n]) => `${name}: ${n}`).join(' · ')}
              </p>
            )}
          </section>

          <div className="grid lg:grid-cols-2 gap-4">
            {/* Recent checks */}
            <section className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
              <h2 className="px-4 pt-4 pb-2 text-sm font-bold text-gray-900">Latest checks in the app</h2>
              {stats.recent.length === 0 && <p className="px-4 pb-4 text-sm text-gray-500">No checks done in the app yet this week.</p>}
              <div className="divide-y divide-gray-100">
                {stats.recent.map(c => (
                  <Link key={c.id} to={`/trailers/${c.trailer_id}/checks/${c.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900 truncate">{c.label_at_check || 'Trailer'}</p>
                      <p className="text-xs text-gray-500">{formatDay(c.inspected_on)} · {c.inspector_name}</p>
                    </div>
                    <span className="text-xs font-semibold text-gray-700">{c.issues_count ? `${c.issues_count} issue${c.issues_count === 1 ? '' : 's'}` : 'All good'}</span>
                    <ChevronRight size={15} className="text-gray-400" />
                  </Link>
                ))}
              </div>
            </section>

            {/* Things to sort out */}
            <section className="bg-white rounded-2xl border border-gray-200 p-4 space-y-3">
              <h2 className="text-sm font-bold text-gray-900">To sort out</h2>
              <Link to="/trailers?filter=unlinked" className="flex items-center gap-3 rounded-xl border border-gray-200 p-3 hover:bg-gray-50">
                <span className="text-2xl font-black text-gray-900 w-10 text-center">{stats.unlinked}</span>
                <span className="flex-1 text-sm text-gray-700">trailers at a client but not linked to a client record</span>
                <ChevronRight size={15} className="text-gray-400" />
              </Link>
              <Link to="/clients" className="flex items-center gap-3 rounded-xl border border-gray-200 p-3 hover:bg-gray-50">
                <span className="text-2xl font-black text-gray-900 w-10 text-center">{stats.uninsured.length}</span>
                <span className="flex-1 text-sm text-gray-700">
                  {stats.uninsured.length
                    ? <>client{stats.uninsured.length === 1 ? '' : 's'} with trailers but <b>no insurance</b>: {stats.uninsured.map(c => c.name).join(', ')}</>
                    : 'clients with trailers but no insurance'}
                </span>
                <ShieldAlert size={16} className="text-gray-400" />
              </Link>
            </section>
          </div>
        </>
      )}
    </div>
  )
}
