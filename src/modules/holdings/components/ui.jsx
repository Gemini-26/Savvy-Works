import { X, ChevronRight, MapPin, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { HOLDINGS } from '../../../shared/division'
import { STATUSES, checkStatus, describeLocation, trailerName, trailerIds } from '../fleet'

// Small building blocks shared by the Holdings driver and manager screens.

export const inputCls =
  'w-full px-3 py-2.5 text-sm border border-gray-300 rounded-xl bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent'

export function PrimaryButton({ children, className = '', ...props }) {
  return (
    <button
      type="button"
      {...props}
      className={`flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50 transition-colors ${className}`}
      style={{ background: HOLDINGS.blue, color: '#ffffff', ...(props.style || {}) }}
    >
      {children}
    </button>
  )
}

export function DarkButton({ children, className = '', ...props }) {
  return (
    <button
      type="button"
      {...props}
      className={`flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50 ${className}`}
      style={{ background: HOLDINGS.black, color: '#ffffff' }}
    >
      {children}
    </button>
  )
}

export function StatusPill({ status }) {
  const s = STATUSES[status] || STATUSES.deployed
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700 whitespace-nowrap">
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: s.dot }} />
      {s.label}
    </span>
  )
}

// "Due" (black) / "Up to date" (blue) chip for the weekly check.
//   onDark – sits on a black header, so "due" is blue instead of black.
export function CheckPill({ trailer, onDark = false }) {
  const c = checkStatus(trailer)
  return c.due ? (
    <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap" style={{ background: onDark ? HOLDINGS.blue : HOLDINGS.black, color: '#ffffff' }}>
      Check due
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap" style={{ background: '#ecf8fe', color: '#0a70a5' }}>
      Checked
    </span>
  )
}

export function TrailerCard({ trailer, to }) {
  const c = checkStatus(trailer)
  const issues = trailer.last_issues_count || 0
  return (
    <Link to={to} className="flex items-center gap-3 bg-white rounded-2xl border border-gray-200 p-3.5 hover:bg-gray-50 active:bg-gray-100">
      <span
        className="w-12 h-12 rounded-xl flex flex-col items-center justify-center shrink-0 leading-none"
        style={{ background: HOLDINGS.black, color: '#ffffff' }}
      >
        <span className="text-[9px] font-semibold tracking-wider" style={{ color: HOLDINGS.blue }}>NO.</span>
        <span className="text-sm font-black">{trailer.serial_no || '—'}</span>
      </span>
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2 min-w-0">
          <span className="text-sm font-bold text-gray-900 truncate">{trailerName(trailer)}</span>
          <StatusPill status={trailer.status} />
        </span>
        <span className="flex items-center gap-1 text-xs text-gray-500 truncate">
          <MapPin size={12} className="shrink-0" /> {describeLocation(trailer.location)}
        </span>
        <span className="flex items-center gap-2 text-[11px] mt-0.5">
          <span className={c.due ? 'font-semibold text-gray-900' : 'text-gray-500'}>{c.text}</span>
          {issues > 0 && (
            <span className="inline-flex items-center gap-0.5 text-gray-700">
              <AlertTriangle size={11} /> {issues} issue{issues === 1 ? '' : 's'}
            </span>
          )}
        </span>
      </span>
      <span className="flex flex-col items-end gap-1 shrink-0">
        <CheckPill trailer={trailer} />
        <ChevronRight size={16} className="text-gray-400" />
      </span>
    </Link>
  )
}

export function TrailerIdsLine({ trailer, className = '' }) {
  const ids = trailerIds(trailer)
  return ids ? <p className={`text-xs text-gray-500 ${className}`}>{ids}</p> : null
}

// Bottom sheet on phones, centred dialog on bigger screens.
export function Sheet({ title, onClose, children, footer }) {
  return (
    <div className="fixed inset-0 z-[9998] flex items-end sm:items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-2xl max-h-[92vh] flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="text-base font-bold text-gray-900">{title}</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full text-gray-400 hover:bg-gray-100" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="px-5 py-4 overflow-y-auto space-y-4">{children}</div>
        {footer && <div className="px-5 py-4 border-t border-gray-100 pb-safe-4">{footer}</div>}
      </div>
    </div>
  )
}

export function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-gray-600 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-gray-400 mt-1">{hint}</span>}
    </label>
  )
}

export function ErrorNote({ children }) {
  if (!children) return null
  return <p className="text-sm rounded-xl px-3 py-2 bg-red-50 text-red-700 border border-red-200">{children}</p>
}

export function SuccessNote({ children }) {
  if (!children) return null
  return (
    <p className="flex items-center gap-2 text-sm rounded-xl px-3 py-2" style={{ background: '#ecf8fe', color: '#0a70a5' }}>
      <CheckCircle2 size={16} /> {children}
    </p>
  )
}

export function Loading({ text = 'Loading…' }) {
  return <p className="p-6 text-center text-sm text-gray-400">{text}</p>
}

export function StatCard({ label, value, sub, dark = false, to }) {
  const body = (
    <div
      className="rounded-2xl p-4 h-full border"
      style={dark ? { background: HOLDINGS.black, borderColor: HOLDINGS.black } : { background: '#ffffff', borderColor: '#e5e5e5' }}
    >
      <p className="text-[11px] font-bold uppercase tracking-widest" style={{ color: dark ? HOLDINGS.blue : '#737373' }}>{label}</p>
      <p className="text-3xl font-black mt-1" style={{ color: dark ? '#ffffff' : '#0b0b0b' }}>{value}</p>
      {sub && <p className="text-xs mt-0.5" style={{ color: dark ? 'rgba(255,255,255,0.6)' : '#737373' }}>{sub}</p>}
    </div>
  )
  return to ? <Link to={to} className="block hover:opacity-90">{body}</Link> : body
}
