import { DIVISIONS, HOLDINGS } from '../division'

// "Plumbing" / "Holdings" chip: tells people which app they're signed in to.
// Fixed colours (not palette classes) so a colour theme can't change them.
//   onDark – sits on a black or dark header
export default function DivisionBadge({ division = 'plumbing', onDark = false, className = '' }) {
  const holdings = division === 'holdings'
  const style = holdings
    ? { background: HOLDINGS.blue, color: '#ffffff' }
    : onDark
      ? { background: '#CC2525', color: '#ffffff' }
      : { background: '#fef2f2', color: '#b91c1c', boxShadow: 'inset 0 0 0 1px #fecaca' }

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider whitespace-nowrap ${className}`}
      style={style}
      title={`You're signed in to ${DIVISIONS[holdings ? 'holdings' : 'plumbing'].name}`}
    >
      {DIVISIONS[holdings ? 'holdings' : 'plumbing'].label}
    </span>
  )
}
