import { useState } from 'react'
import { ArrowLeft, Download, Eye, PenLine } from 'lucide-react'
import SignaturePad from '../../../../shared/components/SignaturePad'
import { formatCheckDate, todayIso } from '../../vehicleChecklist'
import { ANNEXURE_TITLE, groupByList, shortBy } from '../../toolCheck'
import { makeToolCheckPdf, toolCheckFileName } from '../../utils/toolCheckPdf'

function formatStamp(ts) {
  if (!ts) return ''
  return new Date(ts).toLocaleString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

// One saved tool check, read-only, with its annexure.
//   onSign(signature, comments)  shows the annexure signing box while unsigned
//   onDelete                     offers to undo a mistake while unsigned
//   showPdf                      View PDF / Download PDF buttons (admins)
export default function ToolCheckView({ check, onBack, onSign, signIntro, onDelete, showPdf = false }) {
  const [signature, setSignature] = useState(null)
  const [comments, setComments] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [error, setError] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const items = Array.isArray(check.items) ? check.items : []
  const short = items.filter(i => shortBy(i) > 0)
  const signed = !!check.technician_signature

  async function sign() {
    if (!agreed) { setError('Tick the box to confirm you have read the annexure.'); return }
    if (!signature) { setError('Draw a signature first.'); return }
    setBusy(true); setError(null)
    try { await onSign(signature, comments.trim()) } catch (err) { setError(err.message || 'Could not save the signature.') } finally { setBusy(false) }
  }

  async function remove() {
    setBusy(true); setError(null)
    try { await onDelete() } catch (err) { setError(err.message || 'Could not delete the check.'); setConfirmDelete(false) } finally { setBusy(false) }
  }

  // The tab must open straight from the click or the browser blocks it as a pop-up.
  async function viewPdf() {
    const tab = window.open('', '_blank')
    try { tab?.document.write('<p style="font-family:sans-serif;color:#555;padding:24px">Preparing the PDF…</p>') } catch { /* fine */ }
    setPdfBusy(true); setError(null)
    try {
      const url = (await makeToolCheckPdf(check)).output('bloburl')
      if (tab) tab.location.href = url
      else window.open(url, '_blank')
    } catch (err) {
      tab?.close()
      setError(err.message || 'Could not make the PDF.')
    } finally {
      setPdfBusy(false)
    }
  }

  async function downloadPdf() {
    setPdfBusy(true); setError(null)
    try { (await makeToolCheckPdf(check)).save(toolCheckFileName(check)) } catch (err) { setError(err.message || 'Could not make the PDF.') } finally { setPdfBusy(false) }
  }

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft size={16} /> Back
      </button>

      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <p className="text-base font-bold text-gray-900">Tool check · {check.technician_name || '—'}</p>
            <p className="text-sm text-gray-500">Checked {formatCheckDate(check.check_date)} by {check.checked_by_name || '—'}</p>
            <p className="text-sm text-gray-500">Vehicle: {check.vehicle_registration ? `${check.vehicle_registration}${check.vehicle_code ? ` · ${check.vehicle_code}` : ''}` : 'None'}</p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${short.length ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
              {short.length ? `${short.length} of ${items.length} short` : `All ${items.length} there`}
            </span>
            <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${signed ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>
              {signed ? 'Annexure signed' : 'Annexure not signed yet'}
            </span>
          </div>
        </div>
        {showPdf && (
          <div className="flex flex-wrap gap-2 pt-1">
            <button disabled={pdfBusy} onClick={viewPdf}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
              <Eye size={14} /> {pdfBusy ? 'Preparing…' : 'View PDF'}
            </button>
            <button disabled={pdfBusy} onClick={downloadPdf}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50">
              <Download size={14} /> Download PDF
            </button>
          </div>
        )}
      </div>

      {short.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-semibold text-red-700 uppercase tracking-wide">Short</p>
          {short.map(i => (
            <p key={i.key} className="text-sm text-red-800">
              <span className="font-medium">{i.name}</span> — {i.actual} of {i.expected} ({shortBy(i)} missing){i.note ? ` · ${i.note}` : ''}
            </p>
          ))}
        </div>
      )}

      {groupByList(items).map(group => (
      <div key={group.title || 'tools'} className="bg-white rounded-xl border border-gray-200">
        {group.title && <p className="px-4 pt-3 text-xs font-semibold text-gray-400 uppercase tracking-wide">{group.title}</p>}
        <div className="px-4 pt-3 pb-2 flex text-[11px] font-semibold text-gray-400 uppercase tracking-wide gap-3">
          <span className="flex-1">Product name</span><span className="w-12 text-center">Exp.</span><span className="w-12 text-center">Actual</span>
        </div>
        <div className="divide-y divide-gray-100">
          {group.items.map(i => {
            const miss = shortBy(i)
            return (
              <div key={i.key} className={`px-4 py-2 text-sm ${miss ? 'bg-red-50/60' : ''}`}>
                <div className="flex items-center gap-3">
                  <span className="flex-1 min-w-0 text-gray-800">{i.name}</span>
                  <span className="w-12 text-center text-gray-500 tabular-nums">{i.expected}</span>
                  <span className={`w-12 text-center font-semibold tabular-nums ${miss ? 'text-red-700' : 'text-green-700'}`}>{i.actual}</span>
                </div>
                {(i.serial || i.note) && (
                  <p className="text-xs text-gray-500 mt-0.5">{[i.serial && `S/N ${i.serial}`, i.note].filter(Boolean).join(' · ')}</p>
                )}
              </div>
            )
          })}
        </div>
      </div>
      ))}

      <div className="bg-white rounded-xl border border-gray-200 p-3">
        <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Checked by</p>
        <img src={check.admin_signature} alt={`Signature of ${check.checked_by_name || 'checker'}`} className="h-16 w-auto max-w-full object-contain mt-1 bg-white rounded" />
        <p className="text-sm font-medium text-gray-900">{check.checked_by_name || '—'}</p>
        <p className="text-xs text-gray-500">{formatStamp(check.admin_signed_at)}</p>
      </div>

      <div className={`bg-white rounded-xl border-2 p-4 space-y-3 ${signed ? 'border-green-300' : 'border-amber-300'}`}>
        <p className="text-sm font-bold text-gray-900 uppercase">{ANNEXURE_TITLE}</p>
        <div className="space-y-2">
          {String(check.annexure_text || '').split(/\n\s*\n/).map((p, n) => (
            <p key={n} className="text-sm text-gray-700 leading-relaxed">{p}</p>
          ))}
        </div>

        {signed ? (
          <div className="space-y-2 pt-3 border-t border-gray-100">
            <div>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Employee comments / explanation</p>
              <p className="text-sm text-gray-800 whitespace-pre-wrap">{check.technician_comments || 'None.'}</p>
            </div>
            <div className="grid sm:grid-cols-3 gap-3 items-end">
              <div><p className="text-xs text-gray-400">Technician name</p><p className="text-sm font-medium text-gray-900">{check.technician_name}</p></div>
              <div>
                <p className="text-xs text-gray-400">Technician signature</p>
                <img src={check.technician_signature} alt={`Signature of ${check.technician_name}`} className="h-16 w-auto max-w-full object-contain bg-white rounded" />
              </div>
              <div>
                <p className="text-xs text-gray-400">Date</p>
                <p className="text-sm text-gray-900">{formatStamp(check.technician_signed_at)}</p>
                <p className="text-xs text-gray-500">{check.technician_signed_where === 'own_phone' ? 'signed on own phone' : 'signed in person'}</p>
              </div>
            </div>
          </div>
        ) : onSign ? (
          <div className="space-y-3 pt-3 border-t border-gray-100">
            <p className="flex items-center gap-2 text-sm font-bold text-gray-900"><PenLine size={16} /> {signIntro || 'Sign the annexure'}</p>
            <label className="block">
              <span className="text-xs font-medium text-gray-500">Employee comments / explanation (optional)</span>
              <textarea value={comments} onChange={e => setComments(e.target.value)} rows={3}
                placeholder={short.length ? 'Explain anything that is short or missing…' : 'Anything you want to add'}
                className="mt-1 w-full px-3 py-2 text-sm rounded-lg border border-gray-200" />
            </label>
            <div className="grid sm:grid-cols-2 gap-2 text-sm">
              <p><span className="text-gray-500">Technician name:</span> <span className="font-medium text-gray-900">{check.technician_name}</span></p>
              <p><span className="text-gray-500">Date:</span> <span className="font-medium text-gray-900">{formatCheckDate(todayIso())}</span></p>
            </div>
            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} className="mt-0.5" />
              I have read the checklist and this annexure, and I agree with it.
            </label>
            <SignaturePad onChange={setSignature} />
            <button disabled={busy} onClick={sign}
              className="w-full sm:w-auto bg-blue-600 text-white px-5 py-2.5 rounded-lg text-sm font-semibold disabled:opacity-50">
              {busy ? 'Saving…' : 'Sign the annexure'}
            </button>
          </div>
        ) : (
          <p className="text-sm text-amber-700 font-medium pt-3 border-t border-gray-100">Waiting for {check.technician_name || 'the technician'} to sign.</p>
        )}
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}

      {!signed && onDelete && (
        confirmDelete ? (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-gray-600">Delete this tool check? This can't be undone.</span>
            <button disabled={busy} onClick={remove} className="text-xs font-semibold bg-red-600 text-white px-3 py-1.5 rounded-lg disabled:opacity-50">Delete</button>
            <button onClick={() => setConfirmDelete(false)} className="text-xs font-medium text-gray-600 px-3 py-1.5">Cancel</button>
          </div>
        ) : (
          <button onClick={() => setConfirmDelete(true)} className="text-xs font-medium text-red-600 hover:text-red-700">
            Delete this tool check (only until the technician signs)
          </button>
        )
      )}
    </div>
  )
}
