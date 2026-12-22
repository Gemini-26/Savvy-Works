import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { jobStatusScope } from '../modules/jobs/services/jobService'
import { invoiceStatusScope } from '../modules/finance/services/invoiceService'
import { quoteStatusScope } from '../modules/quotes/services/quoteService'
import { leadStatusScope } from '../modules/leads/services/leadService'
import { supplierActiveScope } from '../modules/finance/services/supplierService'
import AppointmentNotifications from '../shared/components/AppointmentNotifications.jsx'
import {
  Briefcase, FileText, DollarSign, Users,
  Target, Truck, CheckCircle, AlertCircle,
  ArrowRight
} from 'lucide-react'

// ── Dashboard counts ─────────────────────────────────────────────────────────
// Every tile counts with the SAME filter as the list it opens (the *StatusScope
// helpers live next to each list's fetch function), so the number on a tile is
// always the number of rows on the page behind it. `hint` says what is counted.
const head = table => supabase.from(table).select('*', { count: 'exact', head: true })

function scoped(table, scope) {
  const q = scope.apply(head(table))
  return scope.orGroup ? q.or(scope.orGroup) : q
}

const TILES = [
  { key: 'jobs',            label: 'Active Jobs',      to: '/jobs/active',
    hint: 'Not completed, invoiced or cancelled',
    query: () => scoped('jobs', jobStatusScope('active')).is('archived_at', null),
    icon: Briefcase, color: 'text-blue-600', bg: 'bg-blue-50' },
  { key: 'quotes',          label: 'Open Quotes',      to: '/quotes/open',
    hint: 'Draft, sent, actioned or accepted',
    query: () => quoteStatusScope('open')(head('quotes')),
    icon: FileText, color: 'text-teal-600', bg: 'bg-teal-50' },
  { key: 'invoices',        label: 'Unpaid Invoices',  to: '/finance/invoices/outstanding',
    hint: 'Sent, not yet paid (no drafts)',
    query: () => scoped('invoices', invoiceStatusScope('outstanding')),
    icon: DollarSign, color: 'text-violet-600', bg: 'bg-violet-50' },
  { key: 'customers',       label: 'Customers',        to: '/contacts/customers/active',
    hint: 'Customers marked active',
    query: () => head('customers').eq('status', 'active'),
    icon: Users, color: 'text-orange-600', bg: 'bg-orange-50' },
  { key: 'leads',           label: 'Open Leads',       to: '/leads/open',
    hint: 'Not converted or rejected',
    query: () => leadStatusScope('open')(head('leads')),
    icon: Target, color: 'text-green-600', bg: 'bg-green-50' },
  { key: 'completedJobs',   label: 'Completed Jobs',   to: '/jobs/completed',
    hint: 'Completed, not yet invoiced',
    query: () => scoped('jobs', jobStatusScope('completed')).is('archived_at', null),
    icon: CheckCircle, color: 'text-emerald-600', bg: 'bg-emerald-50' },
  { key: 'overdueInvoices', label: 'Overdue Invoices', to: '/finance/invoices/overdue',
    hint: 'Unpaid and past the due date',
    query: () => scoped('invoices', invoiceStatusScope('overdue')),
    icon: AlertCircle, color: 'text-red-600', bg: 'bg-red-50', urgentWhenAny: true },
  { key: 'suppliers',       label: 'Active Suppliers', to: '/contacts/suppliers/active',
    hint: 'Suppliers marked active',
    query: () => supplierActiveScope(true)(head('suppliers')),
    icon: Truck, color: 'text-slate-600', bg: 'bg-slate-50' },
]

// A count that fails to load shows "—" instead of a misleading 0.
async function fetchStats() {
  const results = await Promise.all(TILES.map(t => t.query()))
  return Object.fromEntries(TILES.map((t, i) => [t.key, results[i].error ? null : (results[i].count ?? 0)]))
}

// ── Fetch recent jobs ─────────────────────────────────────────────────────────
async function fetchRecentJobs() {
  const { data } = await supabase
    .from('jobs')
    .select('id, job_ref, title, status, priority, scheduled_for, customers(customer_name)')
    .is('archived_at', null)
    .order('created_at', { ascending: false })
    .limit(6)
  return data ?? []
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const STATUS_STYLES = {
  scheduled:   'bg-blue-50 text-blue-700',
  in_progress: 'bg-yellow-50 text-yellow-700',
  on_hold:     'bg-gray-100 text-gray-600',
  completed:   'bg-green-50 text-green-700',
  cancelled:   'bg-red-50 text-red-600',
  invoiced:    'bg-purple-50 text-purple-700',
}
const PRIORITY_DOT = {
  low:    'bg-gray-300',
  normal: 'bg-blue-400',
  high:   'bg-orange-400',
  urgent: 'bg-red-500',
}

function formatDate(d) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })
}

// ── Component ─────────────────────────────────────────────────────────────────
export default function Dashboard() {
  const [stats,      setStats]      = useState(null)
  const [recentJobs, setRecentJobs] = useState([])
  const [loading,    setLoading]    = useState(true)

  useEffect(() => {
    Promise.all([fetchStats(), fetchRecentJobs()]).then(([s, j]) => {
      setStats(s)
      setRecentJobs(j)
      setLoading(false)
    })
  }, [])

  const statCards = stats
    ? TILES.map(t => ({ ...t, value: stats[t.key], urgent: t.urgentWhenAny && stats[t.key] > 0 }))
    : []

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {new Date().toLocaleDateString('en-ZA', { weekday:'long', year:'numeric', month:'long', day:'numeric' })}
          </p>
        </div>
        <Link
          to="/jobs/new"
          className="flex items-center gap-1.5 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold
                     hover:bg-blue-700 transition-colors shadow-sm"
        >
          + New Job
        </Link>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 mb-8">
        {loading
          ? Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="bg-white rounded-xl border border-gray-200 p-5 animate-pulse">
                <div className="w-10 h-10 bg-gray-100 rounded-lg mb-3" />
                <div className="h-7 bg-gray-100 rounded w-12 mb-1.5" />
                <div className="h-4 bg-gray-100 rounded w-24" />
              </div>
            ))
          : statCards.map(card => {
              const Icon = card.icon
              return (
                <Link
                  key={card.label}
                  to={card.to}
                  className={`bg-white rounded-xl border p-5 hover:shadow-md transition-shadow group
                    ${card.urgent ? 'border-red-200' : 'border-gray-200'}`}
                >
                  <div className={`w-10 h-10 ${card.bg} rounded-lg flex items-center justify-center mb-3`}>
                    <Icon size={20} className={card.color} />
                  </div>
                  <div className="text-2xl font-bold text-gray-900 tabular-nums">{card.value ?? '—'}</div>
                  <div className="text-sm text-gray-500 mt-0.5 flex items-center justify-between">
                    {card.label}
                    <ArrowRight size={14} className="opacity-0 group-hover:opacity-100 transition-opacity text-gray-400" />
                  </div>
                  <div className="text-[11px] text-gray-400 mt-1">
                    {card.value == null ? "Couldn't load — refresh to try again" : card.hint}
                  </div>
                </Link>
              )
            })
        }
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
      <AppointmentNotifications />

      {/* Recent jobs table */}
      <div className="bg-white rounded-xl border border-gray-200 min-w-0">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-900">Recent Jobs</h2>
          <Link to="/jobs" className="text-sm text-blue-600 hover:text-blue-700 font-medium">
            View all →
          </Link>
        </div>

        {loading ? (
          <div className="p-8 text-center text-gray-400 text-sm">Loading…</div>
        ) : recentJobs.length === 0 ? (
          <div className="p-8 text-center">
            <div className="text-4xl mb-3">📋</div>
            <div className="text-gray-500 text-sm">No jobs yet. <Link to="/jobs/new" className="text-blue-600">Create your first job →</Link></div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs font-semibold text-gray-400 uppercase tracking-wider border-b border-gray-100">
                  <th className="text-left px-5 py-3">Job #</th>
                  <th className="text-left px-5 py-3">Title</th>
                  <th className="text-left px-5 py-3">Customer</th>
                  <th className="text-left px-5 py-3">Status</th>
                  <th className="text-left px-5 py-3">Scheduled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {recentJobs.map(job => (
                  <tr key={job.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-5 py-3 font-mono text-xs text-gray-500">{job.job_ref}</td>
                    <td className="px-5 py-3">
                      <Link to={`/jobs/${job.id}`} className="font-medium text-gray-900 hover:text-blue-600 flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${PRIORITY_DOT[job.priority] ?? 'bg-gray-300'}`} />
                        {job.title}
                      </Link>
                    </td>
                    <td className="px-5 py-3 text-gray-600">{job.customers?.customer_name ?? '—'}</td>
                    <td className="px-5 py-3">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium capitalize
                        ${STATUS_STYLES[job.status] ?? 'bg-gray-100 text-gray-600'}`}>
                        {job.status?.replace('_',' ')}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-gray-500">{formatDate(job.scheduled_for)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      </div>
    </div>
  )
}
