import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, XCircle, LogIn, LogOut, Save, RefreshCw } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { FieldRow, Group, inputCls } from './SettingsControls'
import { formatDateTime } from '../../../shared/utils/formatDate'
import {
  saveXeroSettings, settleXeroPayment, syncXeroPayments, xeroConnectStart, xeroDisconnect, xeroLists, xeroStatus, xeroTenants,
} from '../../finance/services/xeroService'

const btn = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-sm font-semibold border border-gray-300 text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50 transition-colors'
const EMPTY = { tenant_id: '', account_code: '', tax_standard_type: '', tax_zero_type: '', payment_account_id: '' }

// First time round, suggest the obvious choices. The admin still has to save.
function suggest(form, lists) {
  const pick = (current, options, key, ...tests) => {
    if (options.some(o => o[key] === current)) return current
    for (const t of tests) { const o = options.find(t); if (o) return o[key] }
    return ''
  }
  return {
    ...form,
    account_code: pick(form.account_code, lists.accounts, 'code', a => /^sales$/i.test(a.name)),
    tax_standard_type: pick(form.tax_standard_type, lists.taxRates, 'type',
      t => t.rate === 15 && /standard/i.test(t.name) && !/capital/i.test(t.name), t => t.rate === 15),
    // Never suggested: choosing one is what turns payments on.
    payment_account_id: pick(form.payment_account_id, lists.paymentAccounts ?? [], 'id'),
    tax_zero_type: pick(form.tax_zero_type, lists.taxRates, 'type', t => t.rate === 0 && /zero/i.test(t.name) && !/export/i.test(t.name)),
  }
}

// Settings › General Settings › Xero. Saved on its own (not part of the
// General Settings draft): only the `xero` edge function writes these.
export default function XeroPanel({ isAdmin }) {
  const [status, setStatus] = useState(null)
  const [tenants, setTenants] = useState(null)
  const [lists, setLists] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(null)
  const [params, setParams] = useSearchParams()
  // Back from Xero's sign-in page (xero-oauth-callback adds ?xero=…).
  const [message, setMessage] = useState(() => {
    switch (params.get('xero')) {
      case 'connected': return { ok: true, text: 'Xero is connected. Now choose the organisation, sales account and VAT rates below, then save.' }
      case 'cancelled': return { ok: false, text: 'The Xero sign-in was cancelled, so nothing changed.' }
      case 'error':     return { ok: false, text: params.get('xero_msg') || 'The Xero sign-in did not finish. Try again.' }
      default:          return null
    }
  })
  useEffect(() => {
    if (!params.get('xero')) return
    setParams(p => { const n = new URLSearchParams(p); n.delete('xero'); n.delete('xero_msg'); return n }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const chooseTenant = useCallback(async (tenantId, saved = EMPTY) => {
    setForm({ ...saved, tenant_id: tenantId })
    setLists(null)
    if (!tenantId) return
    const l = await xeroLists(tenantId)
    setLists(l)
    setForm(f => (f.tenant_id === tenantId ? suggest(f, l) : f))
  }, [])

  const load = useCallback(async () => {
    try {
      const s = await xeroStatus()
      setStatus(s)
      if (!s.connected) { setTenants(null); setLists(null); return }
      const { tenants: list } = await xeroTenants()
      setTenants(list)
      const saved = s.settings
        ? Object.fromEntries(Object.keys(EMPTY).map(k => [k, s.settings[k] ?? ''])) : EMPTY
      const id = list.some(t => t.id === saved.tenant_id) ? saved.tenant_id : list.length === 1 ? list[0].id : ''
      await chooseTenant(id, id === saved.tenant_id ? saved : EMPTY)
    } catch (e) {
      setStatus(s => s ?? { error: e.message })
      setMessage({ ok: false, text: e.message })
    }
  }, [chooseTenant])

  useEffect(() => { if (isAdmin) load() }, [isAdmin, load])

  async function run(name, work) {
    setBusy(name)
    setMessage(null)
    try { await work() } catch (e) { setMessage({ ok: false, text: e.message }) }
    setBusy(null)
  }

  const connect = () => run('connect', async () => {
    window.location.assign((await xeroConnectStart()).url)
  })
  const disconnect = () => {
    if (!window.confirm('Disconnect Xero? Invoices cannot be sent until an admin connects it again. Nothing in Xero is deleted.')) return
    run('disconnect', async () => {
      const r = await xeroDisconnect()
      await load()
      setMessage({ ok: true, text: r.confirmed ? 'Xero is disconnected.' : 'Xero is disconnected here, but Xero did not confirm. Also remove Savvy Works under Connected apps in Xero.' })
    })
  }
  const save = () => run('save', async () => {
    await saveXeroSettings(form)
    setStatus(await xeroStatus())
    setMessage({ ok: true, text: 'Saved. The Send to Xero button now shows on every invoice.' })
  })

  const sync = () => run('sync', async () => {
    try { setMessage({ ok: true, text: (await syncXeroPayments()).message }) } finally { setStatus(await xeroStatus()) }
  })
  const settle = (id, retry) => run('settle', async () => {
    try { setMessage({ ok: true, text: (await settleXeroPayment(id, retry)).message }) } finally { setStatus(await xeroStatus()) }
  })

  const banner = message && (
    <p role="status" className={`rounded-md px-4 py-2.5 text-sm border ${message.ok ? 'bg-green-50 text-green-800 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>{message.text}</p>
  )

  if (!isAdmin) return <p className="rounded-md border border-gray-200 bg-white px-4 py-3 text-sm text-gray-600">Only admins can see and change the Xero link.</p>
  if (!status) return <p className="text-sm text-gray-500">Loading…</p>
  if (status.error) {
    return (
      <div className="space-y-3">
        {banner}
        <button type="button" className={btn} onClick={() => run('load', load)} disabled={!!busy}><RefreshCw size={15} /> Try again</button>
      </div>
    )
  }

  const keysOk = status.secrets.clientId && status.secrets.clientSecret
  const org = lists?.organisation
  const select = (key, options, label) => (
    <select className={inputCls} aria-label={label} value={form[key]} disabled={!lists || !!busy} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}>
      <option value="">{lists ? 'Choose…' : '-'}</option>
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>
  )
  const rates = pct => (lists?.taxRates ?? []).filter(t => t.rate === pct).map(t => [t.type, `${t.name} (${t.rate}%)`])

  return (
    <div className="space-y-5">
      {banner}

      <Group title="Connection">
        {!keysOk && (
          <FieldRow label="Xero app keys" help="From your app at developer.xero.com. They are saved in Supabase (Edge Functions › Secrets), never in the app.">
            <ul className="space-y-1 text-sm">
              {[['XERO_CLIENT_ID', status.secrets.clientId], ['XERO_CLIENT_SECRET', status.secrets.clientSecret]].map(([name, ok]) => (
                <li key={name} className="flex items-center gap-2">
                  {ok ? <CheckCircle2 size={15} className="text-green-600" /> : <XCircle size={15} className="text-red-500" />}
                  <code className="text-xs text-gray-700">{name}</code> {ok ? 'saved' : 'missing'}
                </li>
              ))}
            </ul>
          </FieldRow>
        )}
        <FieldRow label="Xero sign-in" help={status.connected
          ? `Connected by ${status.connectedBy ?? 'an admin'} on ${formatDateTime(status.connectedAt)}. It stays connected while it is used at least once every 60 days. To add another organisation, press Reconnect.`
          : 'Sign in on Xero’s own page and choose the organisation. Savvy Works may then create invoices, contacts and invoice payments, and read accounts and tax rates. It cannot see your bank transactions.'}>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={connect} disabled={!keysOk || !!busy}>
              <LogIn size={15} /> {busy === 'connect' ? 'Opening Xero…' : status.connected ? 'Reconnect Xero' : 'Connect Xero'}
            </button>
            {status.connected && (
              <button type="button" className={btn} onClick={disconnect} disabled={!!busy}>
                <LogOut size={15} /> {busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}
              </button>
            )}
          </div>
        </FieldRow>
      </Group>

      {status.connected && (
        <Group title="How invoices go into Xero">
          <FieldRow label="Xero organisation" help="Try the Demo Company first. Invoices sent there can still be sent to your real company afterwards.">
            <div className="w-full">
              <select className={inputCls} aria-label="Xero organisation" value={form.tenant_id} disabled={!tenants || !!busy}
                onChange={e => { const id = e.target.value; run('lists', () => chooseTenant(id)) }}>
                <option value="">{tenants ? 'Choose…' : 'Loading…'}</option>
                {(tenants ?? []).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              {org && (
                <p className={`mt-1 text-xs ${org.isDemo ? 'text-amber-700' : 'text-gray-600'}`}>
                  {org.isDemo ? 'Test company: nothing here reaches your real books.' : 'This is a real company. Invoices go into its books as drafts.'}
                </p>
              )}
              {org && org.currency !== 'ZAR' && (
                <p className="mt-1 text-xs text-red-700">This organisation uses {org.currency}, not rand (ZAR). Our rand amounts would be recorded as {org.currency}.</p>
              )}
            </div>
          </FieldRow>
          <FieldRow label="Sales account" help="Every invoice line goes to this income account. Ask your accountant if you are not sure.">
            {select('account_code', (lists?.accounts ?? []).map(a => [a.code, `${a.code} - ${a.name}`]), 'Sales account')}
          </FieldRow>
          <FieldRow label="Tax rate for 15% VAT">
            <div className="w-full">
              {select('tax_standard_type', rates(15), 'Tax rate for 15% VAT')}
              {lists && !rates(15).length && <p className="mt-1 text-xs text-red-700">This organisation has no 15% sales tax rate. Set up South African VAT in Xero first.</p>}
            </div>
          </FieldRow>
          <FieldRow label="Tax rate for 0% VAT" help="Optional. Only needed for lines without VAT. Zero-rated and exempt are different on a VAT return, so check with your accountant.">
            {select('tax_zero_type', rates(0), 'Tax rate for 0% VAT')}
          </FieldRow>
          <FieldRow label="Payments go to" help="Turns on payments both ways. PayFast payments made here are recorded on the Xero invoice, in this account; payments recorded in Xero are brought in here. Use the same PayFast account as the Payfast-Xero link. Leave empty to keep payments off.">
            <div className="w-full">
              {status.canRecordPayments ? (
                <select className={inputCls} aria-label="Payments go to" value={form.payment_account_id} disabled={!lists || !!busy}
                  onChange={e => setForm(f => ({ ...f, payment_account_id: e.target.value }))}>
                  <option value="">{lists ? 'Payments off' : '-'}</option>
                  {(lists?.paymentAccounts ?? []).map(a => <option key={a.id} value={a.id}>{a.name}{a.bank ? ' (bank account)' : ''}</option>)}
                </select>
              ) : (
                <p className="text-sm text-amber-700">Press Reconnect Xero above first. The current sign-in may not record payments.</p>
              )}
            </div>
          </FieldRow>
          <div className="flex justify-end px-5 py-3 border-t border-gray-100 bg-gray-50">
            <button type="button" onClick={save} disabled={!!busy || !lists || !form.account_code || !form.tax_standard_type}
              className="inline-flex items-center gap-1.5 bg-blue-600 text-white px-4 py-2 rounded-md text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
              <Save size={15} /> {busy === 'save' ? 'Saving…' : 'Save Xero settings'}
            </button>
          </div>
        </Group>
      )}

      {status.connected && status.settings?.payment_account_id && (
        <Group title="Payments">
          <div className="flex items-center gap-3 flex-wrap px-5 py-3">
            <p className="mr-auto min-w-0 text-sm text-gray-600">
              Checked every 15 minutes.{' '}
              {status.settings.payments_checked_at ? `Last finished ${formatDateTime(status.settings.payments_checked_at)}.` : 'Not finished yet.'}
            </p>
            <button type="button" className={btn} onClick={sync} disabled={!!busy}>
              <RefreshCw size={15} className={busy === 'sync' ? 'animate-spin' : ''} /> {busy === 'sync' ? 'Checking…' : 'Check payments now'}
            </button>
          </div>
          {status.settings.payments_problem && (
            <p className="px-5 py-2.5 text-sm text-red-700 border-t border-gray-100">The last check did not finish: {status.settings.payments_problem}</p>
          )}
          {!!status.attention?.length && (
            <ul className="divide-y divide-gray-100 border-t border-gray-100">
              {status.attention.map(a => (
                <li key={a.id} className="flex items-center gap-2 flex-wrap px-5 py-2.5 text-sm">
                  <Link to={`/finance/invoices/${a.invoice_id}`} className="mr-auto min-w-0 text-red-700 hover:underline">{a.message}</Link>
                  <button type="button" className={btn} onClick={() => settle(a.id, true)} disabled={!!busy}>Try again</button>
                  <button type="button" className={btn} onClick={() => settle(a.id, false)} disabled={!!busy}>Mark as sorted</button>
                </li>
              ))}
            </ul>
          )}
        </Group>
      )}

      <Group title="Recent Xero activity">
        {!status.recent.length ? <p className="px-5 py-4 text-sm text-gray-500">Nothing yet.</p> : (
          <ul className="divide-y divide-gray-100">
            {status.recent.map(r => (
              <li key={r.id} className="flex gap-3 px-5 py-2.5 text-sm">
                {r.ok ? <CheckCircle2 size={15} className="text-green-600 flex-shrink-0 mt-0.5" /> : <XCircle size={15} className="text-red-500 flex-shrink-0 mt-0.5" />}
                <div className="min-w-0">
                  <p className="text-gray-800 break-words">{r.message}</p>
                  <p className="text-[11px] text-gray-400">{formatDateTime(r.created_at)} · {r.actor_name}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Group>
    </div>
  )
}
