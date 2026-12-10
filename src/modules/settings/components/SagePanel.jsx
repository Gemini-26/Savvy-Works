import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, XCircle, PlugZap, RefreshCw, Save, AlertTriangle } from 'lucide-react'
import { FieldRow, Group, Switch, inputCls } from './SettingsControls'
import { formatDateTime } from '../../../shared/utils/formatDate'
import { sageStatus, sageTest, sageLists, saveSageSettings } from '../../finance/services/sageService'

const btn = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-sm font-semibold border border-gray-300 text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50 transition-colors'

const EMPTY = {
  sage_company_id: null, sage_company_name: null,
  line_mode: 'item', line_selection_id: null, line_selection_name: null,
  tax_type_standard_id: null, tax_type_standard_name: null,
  tax_type_zero_id: null, tax_type_zero_name: null,
  use_our_number: false,
}

const pct = p => (p === null || p === undefined ? '' : ` (${Number(p)}%)`)

// Settings › General Settings › Sage Accounting. Saved on its own (not part of
// the General Settings draft) because it lives in the sage_settings table that
// only the `sage` edge function writes.
export default function SagePanel({ isAdmin }) {
  const [status, setStatus] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [companies, setCompanies] = useState(null)
  const [lists, setLists] = useState(null)
  const [busy, setBusy] = useState(null)       // 'status' | 'test' | 'lists' | 'save'
  const [message, setMessage] = useState(null)

  // Status first; then, if a company is saved and the secrets are in, its lists.
  function applyStatus(s) {
    setStatus(s)
    if (s.settings) setForm({ ...EMPTY, ...s.settings })
    const sec = s.secrets ?? {}
    if (s.settings?.sage_company_id && sec.apiKey && sec.username && sec.password) loadLists(s.settings.sage_company_id)
  }

  function loadStatus() {
    return sageStatus().then(applyStatus).catch(e => setStatus({ error: e.message }))
  }

  useEffect(() => {
    if (isAdmin) loadStatus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin])

  async function loadLists(companyId) {
    if (!companyId) return
    setBusy('lists')
    try {
      const l = await sageLists(companyId)
      setLists(l)
      // First time round: pre-pick the obvious tax types.
      setForm(f => {
        const next = { ...f }
        const active = l.taxTypes.filter(t => t.active)
        if (!next.tax_type_standard_id) {
          const std = active.find(t => Number(t.percentage) === 15 && t.isDefault) || active.find(t => Number(t.percentage) === 15)
          if (std) { next.tax_type_standard_id = std.id; next.tax_type_standard_name = std.name }
        }
        if (!next.tax_type_zero_id) {
          const zero = active.find(t => Number(t.percentage) === 0 && /zero/i.test(t.name)) || active.find(t => Number(t.percentage) === 0)
          if (zero) { next.tax_type_zero_id = zero.id; next.tax_type_zero_name = zero.name }
        }
        return next
      })
    } catch (e) {
      setMessage({ ok: false, text: e.message })
    } finally {
      setBusy(null)
    }
  }

  async function test() {
    setBusy('test')
    setMessage(null)
    try {
      const r = await sageTest()
      setCompanies(r.companies)
      setMessage({ ok: true, text: `Connected to Sage. ${r.companies.length === 1 ? 'One company' : `${r.companies.length} companies`} found.` })
      if (!form.sage_company_id && r.companies.length === 1) {
        const c = r.companies[0]
        setForm(f => ({ ...f, sage_company_id: c.id, sage_company_name: c.name }))
        loadLists(c.id)
      }
    } catch (e) {
      setMessage({ ok: false, text: e.message })
    } finally {
      setBusy(null)
      sageStatus().then(s => setStatus(prev => ({ ...prev, recent: s.recent }))).catch(() => {})
    }
  }

  async function save() {
    setBusy('save')
    setMessage(null)
    try {
      const r = await saveSageSettings(form)
      setForm({ ...EMPTY, ...r.settings })
      setMessage({ ok: true, text: 'Sage settings saved.' })
      sageStatus().then(st => setStatus(prev => ({ ...prev, ...st }))).catch(() => {})
    } catch (e) {
      setMessage({ ok: false, text: e.message })
    } finally {
      setBusy(null)
    }
  }

  const pickCompany = id => {
    const c = companies?.find(x => String(x.id) === String(id))
    setForm(f => ({
      ...f, sage_company_id: c ? c.id : null, sage_company_name: c?.name ?? null,
      line_selection_id: null, line_selection_name: null,
      tax_type_standard_id: null, tax_type_standard_name: null, tax_type_zero_id: null, tax_type_zero_name: null,
    }))
    setLists(null)
    if (c) loadLists(c.id)
  }

  const selectionOptions = useMemo(() => {
    if (!lists) return []
    if (form.line_mode === 'account') {
      return lists.accounts.filter(a => a.active)
        .map(a => ({ id: a.id, label: a.category ? `${a.category} — ${a.name}` : a.name }))
        .sort((a, b) => a.label.localeCompare(b.label))
    }
    return lists.items.filter(i => i.active)
      .map(i => ({ id: i.id, label: i.code ? `${i.code} — ${i.name}` : i.name }))
      .sort((a, b) => a.label.localeCompare(b.label))
  }, [lists, form.line_mode])

  if (!isAdmin) {
    return <p className="rounded-md border border-gray-200 bg-white px-4 py-3 text-sm text-gray-600">Only admins can see and change the Sage link.</p>
  }
  if (!status) return <p className="text-sm text-gray-500">Loading…</p>
  if (status.error) {
    return (
      <div className="flex gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
        <div>
          <p>{status.error}</p>
          <button type="button" onClick={() => { setStatus(null); loadStatus() }} className="mt-2 underline">Try again</button>
        </div>
      </div>
    )
  }

  const s = status.secrets ?? {}
  const secretsOk = s.apiKey && s.username && s.password
  const lockedFields = !lists
  const selectionName = id => selectionOptions.find(o => String(o.id) === String(id))?.label ?? null

  return (
    <div className="space-y-5">
      {message && (
        <p className={`rounded-md px-4 py-2.5 text-sm border ${message.ok ? 'bg-green-50 text-green-800 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
          {message.text}
        </p>
      )}

      <Group title="Connection">
        <FieldRow label="Sage login and API key" help={`Kept as secrets on the server, never in the app. Sage server: ${status.apiHost}.`}>
          <ul className="space-y-1 text-sm">
            {[['API key', 'SAGE_API_KEY', s.apiKey], ['Username', 'SAGE_USERNAME', s.username], ['Password', 'SAGE_PASSWORD', s.password]].map(([label, name, ok]) => (
              <li key={name} className="flex items-center gap-2">
                {ok ? <CheckCircle2 size={15} className="text-green-600" /> : <XCircle size={15} className="text-red-500" />}
                <span className="text-gray-800">{label}</span>
                <code className="text-[11px] text-gray-400">{name}</code>
              </li>
            ))}
          </ul>
        </FieldRow>
        {!secretsOk && (
          <div className="px-5 py-4 border-t border-gray-100 text-sm text-gray-700 bg-amber-50/60 space-y-1">
            <p className="font-semibold">To connect Sage:</p>
            <ol className="list-decimal ml-5 space-y-0.5">
              <li>Get the API key from Sage South Africa (the developer API request form).</li>
              <li>Create a Sage user just for Savvy Works, with access to the company.</li>
              <li>In Supabase › Edge Functions › Secrets, add <code>SAGE_API_KEY</code>, <code>SAGE_USERNAME</code> and <code>SAGE_PASSWORD</code>.</li>
              <li>Come back here and press Test connection.</li>
            </ol>
          </div>
        )}
        <FieldRow label="Test connection" help="Logs in to Sage and lists the companies this login can see. Sage locks the login for up to an hour after 20 failed logins, so fix the details before trying many times.">
          <button type="button" className={btn} onClick={test} disabled={!secretsOk || !!busy}>
            <PlugZap size={15} /> {busy === 'test' ? 'Connecting…' : 'Test connection'}
          </button>
        </FieldRow>
        <FieldRow label="Sage company" help="The company in Sage that invoices go to. Changing it forgets which Sage customer each of ours was linked to.">
          {companies ? (
            <select className={inputCls} value={form.sage_company_id ?? ''} onChange={e => pickCompany(e.target.value)} disabled={!!busy}>
              <option value="">Choose…</option>
              {companies.map(c => <option key={c.id} value={c.id}>{c.name} (ID {c.id})</option>)}
            </select>
          ) : (
            <span className="text-sm text-gray-700">
              {form.sage_company_id ? `${form.sage_company_name ?? 'Company'} (ID ${form.sage_company_id})` : 'Not chosen yet — press Test connection.'}
            </span>
          )}
        </FieldRow>
      </Group>

      <Group title="How invoices go into Sage" aside={form.sage_company_id && (
        <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline disabled:opacity-50"
          onClick={() => loadLists(form.sage_company_id)} disabled={!!busy || !secretsOk}>
          <RefreshCw size={12} className={busy === 'lists' ? 'animate-spin' : ''} /> {busy === 'lists' ? 'Loading Sage lists…' : 'Reload Sage lists'}
        </button>
      )}>
        {lockedFields && (
          <p className="px-5 py-3 text-xs text-gray-500 border-b border-gray-100">
            {form.sage_company_id ? 'These come from Sage. Once the connection works the lists load here.' : 'Choose the Sage company first.'}
          </p>
        )}
        <FieldRow label="Invoice lines go to" help="Item: every line goes to one Sage item and keeps its quantity and unit price. Sales account: every line goes to one income account; Sage needs quantity 1 there, so the quantity is written into the line text and the price is the line total.">
          <div className="flex flex-col gap-2 text-sm">
            {[['item', 'A Sage item (e.g. “Plumbing services”)'], ['account', 'A Sage sales account (e.g. “Sales”)']].map(([v, label]) => (
              <label key={v} className="flex items-center gap-2">
                <input type="radio" name="sage-line-mode" checked={form.line_mode === v} disabled={!!busy}
                  onChange={() => setForm(f => ({ ...f, line_mode: v, line_selection_id: null, line_selection_name: null }))} />
                {label}
              </label>
            ))}
          </div>
        </FieldRow>
        <FieldRow label={form.line_mode === 'account' ? 'Sales account' : 'Sage item'}>
          <select className={inputCls} disabled={lockedFields || !!busy} value={form.line_selection_id ?? ''}
            onChange={e => setForm(f => ({ ...f, line_selection_id: e.target.value ? Number(e.target.value) : null, line_selection_name: selectionName(e.target.value) }))}>
            <option value="">{lockedFields ? (form.line_selection_name ?? '—') : 'Choose…'}</option>
            {selectionOptions.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </FieldRow>
        {['standard', 'zero'].map(kind => {
          const key = `tax_type_${kind}_id`
          const nameKey = `tax_type_${kind}_name`
          return (
            <FieldRow key={kind} label={kind === 'standard' ? 'Sage tax type for 15% VAT' : 'Sage tax type for 0% VAT'}
              help={kind === 'standard' ? 'Normally “Standard Rate”.' : 'Used for lines with 0% VAT (zero-rated or exempt). Invoices with any other VAT rate are refused.'}>
              <select className={inputCls} disabled={lockedFields || !!busy} value={form[key] ?? ''}
                onChange={e => {
                  const t = lists?.taxTypes.find(x => String(x.id) === e.target.value)
                  setForm(f => ({ ...f, [key]: t ? t.id : null, [nameKey]: t ? t.name : null }))
                }}>
                <option value="">{lockedFields ? (form[nameKey] ?? '—') : 'Choose…'}</option>
                {(lists?.taxTypes ?? []).filter(t => t.active).map(t => <option key={t.id} value={t.id}>{t.name}{pct(t.percentage)}</option>)}
              </select>
            </FieldRow>
          )
        })}
        <FieldRow label="Use our invoice number in Sage" help="On: Sage's invoice gets our number (e.g. INV-00047) as its document number. Off: Sage numbers it the usual way and our number goes in Sage's Reference.">
          <Switch checked={!!form.use_our_number} onChange={v => setForm(f => ({ ...f, use_our_number: v }))} disabled={!!busy} label="Use our invoice number in Sage" />
        </FieldRow>
        {lists?.partial && (
          <p className="px-5 py-3 text-xs text-amber-700 border-t border-gray-100">Sage has more than 1,000 accounts or items; only the first 1,000 are listed.</p>
        )}
        <div className="flex justify-end px-5 py-3 border-t border-gray-100 bg-gray-50">
          <button type="button" onClick={save} disabled={!!busy || !form.sage_company_id}
            className="inline-flex items-center gap-1.5 bg-blue-600 text-white px-4 py-2 rounded-md text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
            <Save size={15} /> {busy === 'save' ? 'Saving…' : 'Save Sage settings'}
          </button>
        </div>
      </Group>

      <Group title="Recent Sage activity">
        {(status.recent ?? []).length === 0 ? (
          <p className="px-5 py-4 text-sm text-gray-500">Nothing yet.</p>
        ) : (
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
