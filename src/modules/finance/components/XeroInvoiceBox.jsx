import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, ExternalLink, RefreshCw, Send, Calculator } from 'lucide-react'
import { formatDateTime } from '../../../shared/utils/formatDate'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { useSettingsState } from '../../settings/settingsStore'
import { checkInvoiceInXero, fetchInvoiceXeroState, sendInvoiceToXero, settleXeroPayment } from '../services/xeroService'

const centsApart = (a, b) => a !== null && b !== null && Math.round((Number(a) - Number(b)) * 100) !== 0
const STATUS = { DRAFT: 'draft, waiting for approval in Xero', SUBMITTED: 'waiting for approval in Xero', AUTHORISED: 'approved', PAID: 'paid' }
const smallBtn = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50'

// "Send to Xero" on the invoice page (Civils & Plumbing admins only). Until
// Xero has been set up it shows `fallback` (the older Sage box) instead.
export default function XeroInvoiceBox({ invoice, fallback = null, onChanged }) {
  const { profile } = useSettingsState()
  const isAdmin = profile?.role === 'admin' && (profile?.division ?? 'plumbing') === 'plumbing'

  const [state, setState] = useState(undefined)   // undefined = loading, null = not set up
  const [busy, setBusy] = useState(null)          // 'send' | 'check'
  const [message, setMessage] = useState(null)    // { ok, text }
  const [pick, setPick] = useState(null)          // { list, opts, text }

  const load = useCallback(
    () => fetchInvoiceXeroState(invoice.id).then(setState).catch(e => {
      setState(s => s ?? null)
      setMessage({ ok: false, text: e.message })
    }),
    [invoice.id],
  )
  useEffect(() => { if (isAdmin) load() }, [isAdmin, load])

  if (!isAdmin || state === undefined || invoice.status === 'cancelled') return null
  if (state === null) return fallback

  const { settings, link, lastSend, payments } = state

  async function send(opts = {}) {
    if (invoice.status === 'draft' && !opts.allowDraft) {
      if (!window.confirm('This invoice is still a draft here. Changes you make after sending are NOT copied to Xero. Send it anyway?')) return
      opts = { ...opts, allowDraft: true }
    }
    setBusy('send')
    setMessage(null)
    setPick(null)
    try {
      await sendInvoiceToXero(invoice.id, opts)
      setMessage({ ok: true, text: 'Sent to Xero as a draft. Open it in Xero to check and approve it.' })
    } catch (e) {
      if (e.code === 'pick_contact') setPick({ list: e.candidates ?? [], opts, text: e.message })
      else setMessage({ ok: false, text: e.message })
    }
    await load()
    setBusy(null)
  }

  async function check() {
    setBusy('check')
    setMessage(null)
    try {
      setMessage({ ok: true, text: (await checkInvoiceInXero(invoice.id)).message })
      onChanged?.()
    } catch (e) {
      setMessage({ ok: false, text: e.message })
    }
    await load()
    setBusy(null)
  }

  async function settle(id, retry) {
    setBusy('settle')
    setMessage(null)
    try {
      setMessage({ ok: true, text: (await settleXeroPayment(id, retry)).message })
      onChanged?.()
    } catch (e) {
      setMessage({ ok: false, text: e.message })
    }
    await load()
    setBusy(null)
  }

  const sent = link?.status === 'sent'
  const failure = !message && !link && !pick && lastSend && !lastSend.ok
    ? { ok: false, text: `Last try (${formatDateTime(lastSend.created_at)}, ${lastSend.actor_name}): ${lastSend.message}` } : null
  const note = message ?? failure

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 mb-4 space-y-3">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
          <Calculator size={16} />
        </span>
        <div className="mr-auto min-w-0">
          <h2 className="text-sm font-bold text-gray-800">
            Xero
            {settings.is_demo && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Demo Company (test)</span>}
          </h2>
          {sent ? (
            <p className="text-xs text-gray-600 flex items-center gap-1 flex-wrap">
              <CheckCircle2 size={13} className="text-green-600" />
              In Xero as <span className="font-semibold">{link.xero_number}</span>
              ({STATUS[link.xero_status] ?? String(link.xero_status ?? '').toLowerCase()})
              {' '}· sent {formatDateTime(link.sent_at)}{link.sent_by_name ? ` by ${link.sent_by_name}` : ''}
            </p>
          ) : link ? (
            <p className="text-xs text-amber-700">Sending started {formatDateTime(link.started_at)} and has not been confirmed. If it takes longer than 5 minutes, press Check in Xero.</p>
          ) : (
            <p className="text-xs text-gray-500">Not in Xero yet. It goes to {settings.tenant_name} as a draft.</p>
          )}
        </div>
        {link && (
          <button type="button" className={smallBtn} onClick={check} disabled={!!busy}>
            <RefreshCw size={13} className={busy === 'check' ? 'animate-spin' : ''} /> {busy === 'check' ? 'Checking…' : 'Check in Xero'}
          </button>
        )}
        {sent && (
          <a className={smallBtn} href={`https://go.xero.com/AccountsReceivable/View.aspx?InvoiceID=${link.xero_invoice_id}`} target="_blank" rel="noreferrer">
            <ExternalLink size={13} /> Open in Xero
          </a>
        )}
        {!link && (
          <button type="button" onClick={() => send()} disabled={!!busy}
            className="inline-flex items-center gap-1.5 bg-sky-700 text-white px-4 py-1.5 rounded text-sm font-semibold hover:bg-sky-800 disabled:opacity-50 transition-colors">
            <Send size={14} /> {busy === 'send' ? 'Sending to Xero…' : 'Send to Xero'}
          </button>
        )}
      </div>

      {sent && centsApart(link.our_total, invoice.total) && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded px-3 py-2">
          This invoice changed after it was sent ({formatCurrency(link.our_total)} then, {formatCurrency(invoice.total)} now). Xero still has the old one: change it in Xero, or delete the draft there, press Check in Xero, and send it again.
        </p>
      )}
      {sent && centsApart(link.xero_total, link.our_total) && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded px-3 py-2">
          Xero’s total ({formatCurrency(link.xero_total)}) differs from ours ({formatCurrency(link.our_total)}). Check it in Xero before approving; a cent or two is usually VAT rounding.
        </p>
      )}

      {payments.map(p => p.status === 'attention' ? (
        <div key={p.id} className="flex items-center gap-2 flex-wrap text-xs text-red-700 bg-red-50 border border-red-100 rounded px-3 py-2">
          <span className="mr-auto min-w-0">{p.message}</span>
          <button type="button" className={smallBtn} disabled={!!busy} onClick={() => settle(p.id, true)}>Try again</button>
          <button type="button" className={smallBtn} disabled={!!busy} onClick={() => settle(p.id, false)}>Mark as sorted</button>
        </div>
      ) : (
        <p key={p.id} className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded px-3 py-2">
          PayFast payment of {formatCurrency(p.amount)}: {p.status === 'waiting' ? (p.message || 'waiting for Xero.') : 'being recorded in Xero.'}
        </p>
      ))}

      {pick && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
          <p className="text-sm text-amber-900">{pick.text}</p>
          <ul className="space-y-1.5">
            {pick.list.map(c => (
              <li key={c.id} className="flex items-center gap-3 flex-wrap rounded bg-white border border-amber-100 px-3 py-2 text-sm">
                <div className="mr-auto min-w-0">
                  <span className="font-semibold text-gray-800">{c.name}</span>
                  <span className="text-xs text-gray-500">{c.email ? ` · ${c.email}` : ''}{c.phone ? ` · ${c.phone}` : ''}</span>
                </div>
                <button type="button" className={smallBtn} disabled={!!busy} onClick={() => send({ ...pick.opts, contactId: c.id })}>Use this one</button>
              </li>
            ))}
          </ul>
          <div className="flex gap-2 flex-wrap">
            <button type="button" className={smallBtn} disabled={!!busy} onClick={() => send({ ...pick.opts, createNewContact: true })}>
              None of these: create a new contact in Xero
            </button>
            <button type="button" className="px-3 py-1 text-xs font-medium text-gray-500 hover:text-gray-700" onClick={() => setPick(null)}>Cancel</button>
          </div>
        </div>
      )}

      {note && (
        <p role="status" className={`flex gap-2 text-xs rounded px-3 py-2 border ${note.ok ? 'text-green-800 bg-green-50 border-green-100' : 'text-red-700 bg-red-50 border-red-100'}`}>
          {note.ok ? <CheckCircle2 size={14} className="flex-shrink-0 mt-0.5" /> : <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />}
          <span>{note.text}</span>
        </p>
      )}
    </div>
  )
}
