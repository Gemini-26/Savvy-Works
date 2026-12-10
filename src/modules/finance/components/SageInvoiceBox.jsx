import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, AlertTriangle, Send, Calculator } from 'lucide-react'
import { formatDateTime } from '../../../shared/utils/formatDate'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { useSettingsState } from '../../settings/settingsStore'
import { fetchInvoiceSageState, sendInvoiceToSage, clearStuckSageSend } from '../services/sageService'

const STUCK_AFTER_MINUTES = 10
const SETTINGS_LINK = '/settings/general?tab=sage'

// Money amounts differ by at least a cent (rounded, so 1725.01 vs 1725 counts).
const centsApart = (a, b) => Math.round((Number(a) - Number(b)) * 100) !== 0

// "Send to Sage" on the invoice page (admins only). Shows whether the invoice
// is already in Sage, sends it, and lets the admin pick the Sage customer when
// more than one could be the right one.
export default function SageInvoiceBox({ invoice }) {
  const { profile } = useSettingsState()
  const isAdmin = profile?.role === 'admin' && (profile?.division ?? 'plumbing') === 'plumbing'

  const [state, setState] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [candidates, setCandidates] = useState(null)
  const [warning, setWarning] = useState(null)

  const load = useCallback(() => {
    fetchInvoiceSageState(invoice.id)
      .then(st => setState({ ...st, checkedAt: Date.now() }))
      .catch(() => setState(null))
  }, [invoice.id])

  useEffect(() => { if (isAdmin) load() }, [isAdmin, load])

  if (!isAdmin || !state?.available || invoice.status === 'cancelled') return null

  async function send(opts = {}) {
    if (invoice.status === 'draft' && !opts.allowDraft) {
      if (!window.confirm('This invoice is still a draft. Changes made here after sending are NOT copied to Sage. Send it to Sage anyway?')) return
      opts = { ...opts, allowDraft: true }
    }
    setBusy(true)
    setError(null)
    setWarning(null)
    try {
      const r = await sendInvoiceToSage(invoice.id, opts)
      setCandidates(null)
      setWarning(r.warning ?? null)
    } catch (e) {
      if (e.code === 'pick_customer') {
        setCandidates({ list: e.candidates ?? [], opts, message: e.message })
      } else {
        setError(e.message)
      }
    } finally {
      setBusy(false)
      load()
    }
  }

  async function clearStuck() {
    if (!window.confirm('Only do this after checking Sage: is this invoice NOT in Sage? Then it is safe to send it again.')) return
    setBusy(true)
    setError(null)
    try {
      await clearStuckSageSend(invoice.id)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
      load()
    }
  }

  const link = state.link
  const lastFailure = state.log.find(l => !l.ok)
  const stuck = link?.status === 'sending'
    && (state.checkedAt - new Date(link.started_at).getTime()) / 60000 >= STUCK_AFTER_MINUTES
  const changedSince = link?.status === 'sent' && link.our_total !== null
    && centsApart(link.our_total, invoice.total)

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 mb-4 space-y-3">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-green-50 text-green-700">
          <Calculator size={16} />
        </span>
        <div className="mr-auto min-w-0">
          <h2 className="text-sm font-bold text-gray-800">Sage Accounting</h2>
          {link?.status === 'sent' ? (
            <p className="text-xs text-gray-600 flex items-center gap-1 flex-wrap">
              <CheckCircle2 size={13} className="text-green-600" />
              In Sage as <span className="font-semibold">{link.sage_document_number || `ID ${link.sage_invoice_id}`}</span>
              {link.sage_total !== null && <> · {formatCurrency(link.sage_total)}</>}
              {' '}· sent {formatDateTime(link.sent_at)}{link.sent_by_name ? ` by ${link.sent_by_name}` : ''}
            </p>
          ) : stuck ? (
            <p className="text-xs text-amber-700">A send started {formatDateTime(link.started_at)} never finished. Look for this invoice in Sage first.</p>
          ) : link?.status === 'sending' ? (
            <p className="text-xs text-gray-500">Being sent to Sage…</p>
          ) : state.configured ? (
            <p className="text-xs text-gray-500">Not in Sage yet{state.companyName ? ` — goes to ${state.companyName}` : ''}.</p>
          ) : (
            <p className="text-xs text-gray-500">Sage isn’t set up yet. <Link to={SETTINGS_LINK} className="text-blue-600 hover:underline">Set it up in Settings</Link>.</p>
          )}
        </div>
        {!link && (
          <button type="button" onClick={() => send()} disabled={busy || !state.configured}
            className="inline-flex items-center gap-1.5 bg-green-700 text-white px-4 py-1.5 rounded text-sm font-semibold hover:bg-green-800 disabled:opacity-50 transition-colors">
            <Send size={14} /> {busy ? 'Sending to Sage…' : 'Send to Sage'}
          </button>
        )}
        {stuck && (
          <button type="button" onClick={clearStuck} disabled={busy}
            className="bg-amber-100 text-amber-800 px-4 py-1.5 rounded text-sm font-semibold hover:bg-amber-200 disabled:opacity-50 transition-colors">
            Not in Sage — clear and retry
          </button>
        )}
      </div>

      {changedSince && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded px-3 py-2">
          This invoice’s total changed after it was sent ({formatCurrency(link.our_total)} then, {formatCurrency(invoice.total)} now). Sage still has the old one — fix it in Sage by hand.
        </p>
      )}
      {link?.status === 'sent' && link.sage_total !== null && link.our_total !== null
        && centsApart(link.sage_total, link.our_total) && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded px-3 py-2">
          Sage’s total ({formatCurrency(link.sage_total)}) differs from ours ({formatCurrency(link.our_total)}). Usually VAT rounding — check it in Sage.
        </p>
      )}
      {warning && !link && <p className="text-xs text-amber-700">{warning}</p>}

      {candidates && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
          <p className="text-sm text-amber-900">{candidates.message}</p>
          <ul className="space-y-1.5">
            {candidates.list.map(c => (
              <li key={c.id} className="flex items-center gap-3 flex-wrap rounded bg-white border border-amber-100 px-3 py-2 text-sm">
                <div className="mr-auto min-w-0">
                  <span className="font-semibold text-gray-800">{c.name}</span>
                  <span className="text-xs text-gray-500"> · Sage ID {c.id}{c.email ? ` · ${c.email}` : ''}{c.phone ? ` · ${c.phone}` : ''}{c.active ? '' : ' · inactive'}</span>
                </div>
                <button type="button" disabled={busy} onClick={() => send({ ...candidates.opts, sageCustomerId: c.id })}
                  className="px-3 py-1 rounded text-xs font-semibold bg-green-700 text-white hover:bg-green-800 disabled:opacity-50">
                  Use this one
                </button>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => send({ ...candidates.opts, createNewCustomer: true })}
              className="px-3 py-1 rounded text-xs font-semibold border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50">
              None of these — create a new customer in Sage
            </button>
            <button type="button" disabled={busy} onClick={() => setCandidates(null)}
              className="px-3 py-1 rounded text-xs font-medium text-gray-500 hover:text-gray-700">
              Cancel
            </button>
          </div>
        </div>
      )}

      {(error || (!link && lastFailure && !candidates)) && (
        <p className="flex gap-2 text-xs text-red-700 bg-red-50 border border-red-100 rounded px-3 py-2">
          <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
          <span>{error || `Last try (${formatDateTime(lastFailure.created_at)}, ${lastFailure.actor_name}): ${lastFailure.message}`}</span>
        </p>
      )}
    </div>
  )
}
