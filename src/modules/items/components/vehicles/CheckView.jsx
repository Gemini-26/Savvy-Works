import { useState } from 'react'
import { ArrowLeft, CheckCircle2, XCircle, PenLine } from 'lucide-react'
import SignaturePad from '../../../../shared/components/SignaturePad'
import { formatCheckDate } from '../../vehicleChecklist'

function formatStamp(ts) {
  if (!ts) return ''
  return new Date(ts).toLocaleString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function SignatureBox({ title, name, image, when, note }) {
  return (
    <div className="border border-gray-200 rounded-lg p-3">
      <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">{title}</p>
      {image ? (
        <>
          <img src={image} alt={`Signature of ${name || 'signer'}`} className="h-20 w-auto max-w-full object-contain mt-1 bg-white rounded" />
          <p className="text-sm font-medium text-gray-900">{name || '—'}</p>
          <p className="text-xs text-gray-500">{formatStamp(when)}{note ? ` · ${note}` : ''}</p>
        </>
      ) : (
        <p className="text-sm text-amber-600 font-medium mt-1">{name ? `Waiting for ${name} to sign` : 'Not signed'}</p>
      )}
    </div>
  )
}

// One saved check, read-only. `onSign(signature)` shows a "sign as witness"
// box while the driver hasn't signed; `onDelete` offers to undo a mistake.
export default function CheckView({ check, onBack, onSign, signLabel = 'Sign as witness', onDelete }) {
  const [signature, setSignature] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const sections = []
  for (const item of check.items || []) {
    let s = sections.find(x => x.title === item.section)
    if (!s) { s = { title: item.section, items: [] }; sections.push(s) }
    s.items.push(item)
  }
  const issues = (check.items || []).filter(i => i.ok === false)
  const awaitingDriver = !check.driver_signature && check.driver_id

  async function sign() {
    if (!signature) { setError('Draw a signature first.'); return }
    setBusy(true); setError(null)
    try { await onSign(signature) } catch (err) { setError(err.message || 'Could not save the signature.') } finally { setBusy(false) }
  }

  async function remove() {
    setBusy(true); setError(null)
    try { await onDelete() } catch (err) { setError(err.message || 'Could not delete the check.'); setConfirmDelete(false) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft size={16} /> Back
      </button>

      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-1">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <p className="text-base font-bold text-gray-900">{check.vehicle_registration}{check.vehicle_code ? ` · ${check.vehicle_code}` : ''}</p>
            <p className="text-sm text-gray-500">Checked {formatCheckDate(check.check_date)} by {check.checked_by_name || '—'}</p>
            <p className="text-sm text-gray-500">Driver: {check.driver_name || 'None'}</p>
          </div>
          <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${issues.length ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
            {issues.length ? `${issues.length} issue${issues.length === 1 ? '' : 's'}` : 'All OK'}
          </span>
        </div>
      </div>

      {issues.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-semibold text-red-700 uppercase tracking-wide">Issues found</p>
          {issues.map(i => (
            <p key={i.key} className="text-sm text-red-800"><span className="font-medium">{i.label}</span>{i.note ? ` — ${i.note}` : ''}</p>
          ))}
        </div>
      )}

      {sections.map(s => (
        <div key={s.title} className="bg-white rounded-xl border border-gray-200">
          <p className="px-4 pt-3 pb-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">{s.title}</p>
          <div className="divide-y divide-gray-100">
            {s.items.map(i => (
              <div key={i.key} className="px-4 py-2 flex items-start gap-3 text-sm">
                <span className="flex-1 min-w-0 text-gray-800">{i.label}</span>
                {i.kind === 'number' ? (
                  <span className="font-medium text-gray-900 tabular-nums whitespace-nowrap">{i.value != null ? `${i.value.toLocaleString('en-ZA')} ${i.unit || ''}` : '—'}</span>
                ) : i.ok === true ? (
                  <span className="flex items-center gap-1 text-green-700 font-medium"><CheckCircle2 size={15} /> Yes</span>
                ) : i.ok === false ? (
                  <span className="flex items-center gap-1 text-red-700 font-medium"><XCircle size={15} /> No</span>
                ) : <span className="text-gray-400">—</span>}
                {i.note && <span className="basis-full sm:basis-auto sm:max-w-[45%] text-xs text-gray-500 sm:text-right">{i.note}</span>}
              </div>
            ))}
          </div>
        </div>
      ))}

      <div className="grid sm:grid-cols-2 gap-3">
        <SignatureBox title="Checked by" name={check.checked_by_name} image={check.admin_signature} when={check.admin_signed_at} />
        <SignatureBox title="Driver (witness)" name={check.driver_name} image={check.driver_signature} when={check.driver_signed_at}
          note={check.driver_signed_where === 'own_phone' ? 'signed on own phone' : check.driver_signed_where === 'in_person' ? 'signed in person' : ''} />
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}

      {awaitingDriver && onSign && (
        <div className="bg-white rounded-xl border border-blue-200 p-4 space-y-3">
          <p className="flex items-center gap-2 text-sm font-bold text-gray-900"><PenLine size={16} /> {signLabel}</p>
          <p className="text-xs text-gray-500">By signing you confirm you were shown this check of {check.vehicle_registration} and agree with what it records.</p>
          <SignaturePad onChange={setSignature} />
          <button disabled={busy} onClick={sign}
            className="w-full sm:w-auto bg-blue-600 text-white px-5 py-2.5 rounded-lg text-sm font-semibold disabled:opacity-50">
            {busy ? 'Saving…' : 'Sign'}
          </button>
        </div>
      )}

      {awaitingDriver && onDelete && (
        confirmDelete ? (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-gray-600">Delete this check? This can't be undone.</span>
            <button disabled={busy} onClick={remove} className="text-xs font-semibold bg-red-600 text-white px-3 py-1.5 rounded-lg disabled:opacity-50">Delete</button>
            <button onClick={() => setConfirmDelete(false)} className="text-xs font-medium text-gray-600 px-3 py-1.5">Cancel</button>
          </div>
        ) : (
          <button onClick={() => setConfirmDelete(true)} className="text-xs font-medium text-red-600 hover:text-red-700">
            Delete this check (only until the driver signs)
          </button>
        )
      )}
    </div>
  )
}
