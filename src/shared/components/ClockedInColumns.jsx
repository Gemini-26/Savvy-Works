// The "who is clocked in" list on the floating clock button, in two columns:
//   Team Leaders — users who were never team members
//   Assistants / Labourers / Painters / Tilers — team members (clocked in by a
//     technician) and users who used to be team members, each with their job
//     description under their name.

const formatClockTime = value => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

// "1h 05m" — ticking seconds would only be noise in a list.
function formatSince(ms) {
  const totalMinutes = Math.max(0, Math.floor(ms / 60000))
  const h = Math.floor(totalMinutes / 60)
  const m = totalMinutes % 60
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
}

function Person({ p, now, onClockOut, outBusyId }) {
  return (
    <div className={`rounded-lg border px-2 py-1.5 ${p.isMe ? 'border-emerald-300 bg-emerald-50/60' : 'border-gray-200'}`}>
      <p className="text-xs font-semibold text-gray-900 leading-tight break-words">
        {p.name}{p.isMe && <span className="font-normal text-emerald-700"> (you)</span>}
      </p>
      <p className="text-[10px] text-gray-500 leading-tight">{p.sub}</p>
      {p.approvedByMe && <p className="text-[10px] font-semibold text-emerald-700 leading-tight">Approved by you</p>}
      <p className="text-[10px] text-gray-400 leading-tight mt-0.5">
        In {formatClockTime(p.clockIn)} · {formatSince(now - new Date(p.clockIn).getTime())}
      </p>
      {p.place && <p className="text-[10px] text-gray-500 leading-tight break-words">{p.place}</p>}
      {(p.teamShift || p.userShift) && p.canClockOut && onClockOut && (
        <button
          type="button"
          disabled={outBusyId === p.key}
          onClick={() => onClockOut(p)}
          className="mt-1 text-[11px] font-semibold text-red-600 disabled:opacity-50"
        >
          {outBusyId === p.key ? 'Clocking out…' : 'Clock out'}
        </button>
      )}
    </div>
  )
}

function Column({ title, people, empty, now, onClockOut, outBusyId }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-bold text-gray-700 leading-tight mb-1.5">
        {title} <span className="font-semibold text-gray-400">({people.length})</span>
      </p>
      {people.length === 0 ? (
        <p className="text-[11px] text-gray-400">{empty}</p>
      ) : (
        <div className="space-y-1.5">
          {people.map(p => <Person key={p.key} p={p} now={now} onClockOut={onClockOut} outBusyId={outBusyId} />)}
        </div>
      )}
    </div>
  )
}

export default function ClockedInColumns({ leaders, assistants, now, onClockOut, outBusyId }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <Column title="Team Leaders" people={leaders} empty="Nobody yet." now={now} onClockOut={onClockOut} outBusyId={outBusyId} />
      <Column
        title="Assistants / Labourers / Painters / Tilers"
        people={assistants}
        empty="Nobody yet."
        now={now}
        onClockOut={onClockOut}
        outBusyId={outBusyId}
      />
    </div>
  )
}
