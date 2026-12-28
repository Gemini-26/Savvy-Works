import { useState, useEffect, useRef, Fragment } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import Avatar from '../../../shared/components/Avatar'
import {
  fetchInvoice, updateInvoice, deleteInvoice, createPayfastPayment, buildPayfastPaymentLink,
  fetchInvoiceEvents, logInvoiceEvent, markInvoiceRefunded, markInvoiceDisputed, sendInvoiceReceiptEmail,
  markInvoiceSent, refreshDraftInvoiceFromJob,
} from '../services/invoiceService'
import { buildWhatsappLink } from '../../../shared/utils/whatsapp'
import CustomerPicker from '../../../shared/components/CustomerPicker'
import { useItems } from '../../quotes/hooks/useItems'
import LineItemsEditor from '../../quotes/components/LineItemsEditor'
import SageInvoiceBox from '../components/SageInvoiceBox'
import XeroInvoiceBox from '../components/XeroInvoiceBox'
import InvoiceMoneyBox from '../../savvysage/components/InvoiceMoneyBox'
import { fetchJobTechnicianSummary } from '../../planner/services/appointmentService'
import { downloadInvoicePdf, previewInvoicePdf, invoicePdfBase64 } from '../utils/invoicePdf'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { formatDate } from '../../../shared/utils/formatDate'
import { Eye } from 'lucide-react'
import { useEditRule } from '../../settings/editRules'
import EditLockedNote from '../../settings/components/EditLockedNote'
import { paymentMethods } from '../../../shared/constants/settingsLists'
import { fillTemplate } from '../../settings/fillTemplate'
import { getSettings } from '../../settings/settingsStore'

function formatDateTime(iso) {
  if (!iso) return null
  return new Date(iso).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })
}

const STATUSES = ['draft', 'sent', 'outstanding', 'overdue', 'paid', 'cancelled']

const STATUS_LABELS = {
  draft: 'Draft', sent: 'Sent', outstanding: 'Outstanding',
  overdue: 'Overdue', paid: 'Paid', cancelled: 'Cancelled',
}

const STATUS_COLORS = {
  draft:       'bg-gray-100 text-gray-600',
  sent:        'bg-blue-100 text-blue-700',
  outstanding: 'bg-blue-100 text-blue-700',
  overdue:     'bg-red-100 text-red-600',
  paid:        'bg-green-100 text-green-700',
  cancelled:   'bg-gray-100 text-gray-500',
}

const PAYMENT_STATUS_LABELS = {
  failed: 'Payment Failed', refunded: 'Refunded', disputed: 'Disputed',
}

const PAYMENT_STATUS_COLORS = {
  failed: 'bg-red-100 text-red-600', refunded: 'bg-amber-100 text-amber-700', disputed: 'bg-amber-100 text-amber-700',
}

const METHOD_COLORS = {
  PayFast: 'bg-indigo-100 text-indigo-700',
  Cash: 'bg-green-100 text-green-700',
  Card: 'bg-slate-100 text-slate-700',
  EFT: 'bg-cyan-100 text-cyan-700',
  'Account (30-Day)': 'bg-amber-100 text-amber-700',
  'Account (60-Day)': 'bg-amber-100 text-amber-700',
  'Insurance Claim': 'bg-purple-100 text-purple-700',
}

const EVENT_LABELS = {
  link_generated: 'Payment link generated',
  link_sent_whatsapp: 'Sent via WhatsApp',
  link_sent_email: 'Sent via Email',
  payment_completed: 'Payment received',
  payment_failed: 'Payment failed',
  refunded: 'Marked refunded',
  disputed: 'Marked disputed',
  credit_note: 'Credit note',
  voided: 'Voided',
}

const inputCls = 'w-full px-3 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white'

// A comparable fingerprint of a set of lines, to tell whether an edit actually
// changed them (as opposed to just the title, notes, dates…).
const linesKey = items => JSON.stringify(items.map(i => [
  i.item_id || '', i.description || '', Number(i.quantity) || 0, i.unit || '', Number(i.unit_price) || 0, Number(i.tax_rate) || 0,
]))

function Field({ label, children }) {
  return (
    <div className="flex items-start gap-3">
      <label className="w-32 shrink-0 pt-1.5 text-sm text-gray-600 text-right">{label}</label>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  )
}

export default function InvoiceDetailPage() {
  const { id }   = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { items: catalogue, reload: reloadCatalogue } = useItems()

  // Set by the job page's "Create Invoice" so the admin lands here knowing
  // the Materials came across and that previewing/sending is the next step.
  const [justCreated,   setJustCreated]   = useState(!!location.state?.justCreated)
  const [paymentLink,   setPaymentLink]   = useState(null)
  const [linkCopied,    setLinkCopied]    = useState(false)
  const [copying,       setCopying]       = useState(false)
  const [confirmRefresh, setConfirmRefresh] = useState(false)
  const [editing,       setEditing]       = useState(false)
  const [loading,       setLoading]       = useState(true)
  const [saving,        setSaving]        = useState(false)
  const [deleting,      setDeleting]      = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error,         setError]         = useState(null)
  const [form,          setForm]          = useState(null)
  const [lineItems,     setLineItems]     = useState([])
  const editRule = useEditRule('invoices', form?.status)
  const [technicians,   setTechnicians]   = useState([])
  const [paying,        setPaying]        = useState(false)
  const [sending,       setSending]       = useState(false)
  const [sendingEmail,  setSendingEmail]  = useState(false)
  const [events,        setEvents]        = useState([])
  const [showRefund,    setShowRefund]    = useState(false)
  const [refundReason,  setRefundReason]  = useState('')
  const [actionBusy,    setActionBusy]    = useState(false)
  const [moneyKey, setMoneyKey] = useState(0)   // bumped to re-read the SavvySage box
  // Fingerprint of the lines as last loaded, to spot whether a save changed them.
  const loadedLines = useRef('[]')

  useEffect(() => {
    load()
  }, [id])

  function load() {
    setLoading(true)
    fetchInvoice(id)
      .then(data => {
        setForm(data)
        const lines = (data.invoice_items || []).map(li => ({
          item_id: li.item_id || '', description: li.description,
          quantity: li.quantity, unit: li.unit, unit_price: li.unit_price, tax_rate: li.tax_rate,
        }))
        loadedLines.current = linesKey(lines)
        setLineItems(lines)
        setLoading(false)
        if (data.job_id) {
          fetchJobTechnicianSummary(data.job_id).then(setTechnicians).catch(() => setTechnicians([]))
        } else {
          setTechnicians([])
        }
        fetchInvoiceEvents(id).then(setEvents).catch(() => setEvents([]))
      })
      .catch(err => { setError(err.message); setLoading(false) })
  }

  // After Xero brought a payment in or took one out: no loading screen, so the
  // message in the Xero box stays.
  function refreshStatus() {
    fetchInvoice(id).then(data => { setForm(data); setMoneyKey(k => k + 1) }).catch(() => {})
    fetchInvoiceEvents(id).then(setEvents).catch(() => {})
  }

  function set(field, value) {
    setForm(prev => ({ ...prev, [field]: value }))
  }

  async function handleSave(e) {
    e.preventDefault()
    setError(null)

    // Marking status "Paid" by hand (e.g. cash/EFT taken outside PayFast) must
    // also flip payment_status — it's a separate column the PayFast webhook
    // sets together, and the "Send via WhatsApp"/"Preview Payment" actions key
    // off payment_status, not status. Without this, a manually-paid invoice
    // still shows those buttons as if it were unpaid.
    const markingPaidManually = form.status === 'paid' && form.payment_status !== 'paid' && !form.payfast_payment_id
    if (markingPaidManually && !form.payment_method) {
      setError('Pick how this invoice was paid (Cash, EFT, Account, …) before marking it paid.')
      return
    }

    setSaving(true)
    try {
      const paymentFields = (form.status === 'paid' && form.payment_status !== 'paid')
        ? { payment_status: 'paid', paid_at: form.paid_at || new Date().toISOString() }
        : {}

      await updateInvoice(id, {
        customer_id:   form.customer_id   || null,
        title:         form.title         || null,
        status:        form.status,
        issue_date:    form.issue_date    || null,
        due_date:      form.due_date      || null,
        site_address:  form.site_address  || null,
        site_city:     form.site_city     || null,
        site_county:   form.site_county   || null,
        site_postcode: form.site_postcode || null,
        notes:         form.notes         || null,
        terms:         form.terms         || null,
        payment_method: form.payfast_payment_id ? 'PayFast' : (form.payment_method || null),
        ...paymentFields,
      }, lineItems, {
        // Lines changed here also become the job's Materials, so they match.
        syncJob: linesKey(lineItems) !== loadedLines.current,
      })

      if (paymentFields.payment_status) {
        await logInvoiceEvent(id, 'payment_completed', `Marked paid manually via ${form.payment_method || 'unrecorded method'}`)
      }
      setEditing(false)
      load()
    } catch (err) {
      setError(err.message || 'Failed to save changes')
    } finally {
      setSaving(false)
    }
  }

  // Opens the PayFast checkout in a new tab so an admin can see exactly what the
  // customer will see. "Preview" describes who is looking, not what the page can
  // do: against the live gateway this is a real checkout, and completing it takes
  // a real payment. Only the sandbox gateway makes it harmless. Opening it is
  // safe either way — nothing is charged until the checkout is completed — but
  // don't treat this as a dry run when PAYFAST_PROCESS_URL points at live.
  async function handlePreviewPayment() {
    setPaying(true)
    setError(null)
    try {
      const { process_url, fields } = await createPayfastPayment(id)
      const payForm = document.createElement('form')
      payForm.method = 'POST'
      payForm.action = process_url
      payForm.target = '_blank'
      Object.entries(fields).forEach(([key, value]) => {
        const input = document.createElement('input')
        input.type = 'hidden'
        input.name = key
        input.value = value
        payForm.appendChild(input)
      })
      document.body.appendChild(payForm)
      payForm.submit()
      // Removing the form node immediately after submit() can race the
      // browser's async handling of a target="_blank" submission — on some
      // browsers this drops or corrupts the POST body entirely (PayFast then
      // sees no data, or a truncated one that fails signature validation).
      // Deferring the removal lets the browser finish reading the form first.
      setTimeout(() => payForm.remove(), 1000)
    } catch (err) {
      setError(err.message || 'Failed to open payment preview')
    } finally {
      setPaying(false)
    }
  }

  // A fresh PayFast link for this invoice. Handing one to the customer is what
  // makes a draft a live invoice, so a draft becomes Outstanding here — after the
  // link exists, so a failed attempt (e.g. nothing priced yet) leaves it a draft.
  async function generatePaymentLink() {
    const payment = await createPayfastPayment(id)
    const link = buildPayfastPaymentLink(payment)
    if (form.status === 'draft') {
      await markInvoiceSent(id)
      setForm(prev => ({ ...prev, status: 'outstanding' }))
    }
    return link
  }

  const customerPhone = form?.customers?.mobile || form?.customers?.telephone || ''

  async function handleSendWhatsapp() {
    setSending(true)
    setError(null)
    try {
      const link = await generatePaymentLink()
      setPaymentLink(link)
      // Wording from General Settings › Messages.
      const message = fillTemplate(getSettings().messages.invoiceWhatsapp, {
        customer: form.customers?.customer_name, ref: form.invoice_ref, title: form.title,
        total: formatCurrency(form.total), link,
      })
      window.open(buildWhatsappLink(customerPhone, message), '_blank', 'noopener')
      await logInvoiceEvent(id, 'link_sent_whatsapp', `Sent to ${customerPhone || 'customer'}`)
      fetchInvoiceEvents(id).then(setEvents).catch(() => {})
    } catch (err) {
      setError(err.message || 'Failed to create payment link')
    } finally {
      setSending(false)
    }
  }

  async function handleCopyLink() {
    setCopying(true)
    setError(null)
    setLinkCopied(false)
    try {
      const link = await generatePaymentLink()
      setPaymentLink(link)
      // Clipboard access can be refused (permissions, insecure context); the
      // link is still shown in the box below to copy by hand.
      await navigator.clipboard.writeText(link).then(() => setLinkCopied(true)).catch(() => {})
      fetchInvoiceEvents(id).then(setEvents).catch(() => {})
    } catch (err) {
      setError(err.message || 'Failed to create payment link')
    } finally {
      setCopying(false)
    }
  }

  async function handleRefreshFromJob() {
    setActionBusy(true)
    setError(null)
    try {
      await refreshDraftInvoiceFromJob(id, { id: form.job_id, quote_id: form.jobs?.quote_id })
      setConfirmRefresh(false)
      load()
    } catch (err) {
      setError(err.message || 'Failed to refresh from the job')
    } finally {
      setActionBusy(false)
    }
  }

  function handleSendReceiptWhatsapp() {
    const phone = form.customers?.mobile || form.customers?.telephone || ''
    const message = fillTemplate(getSettings().messages.receiptWhatsapp, {
      customer: form.customers?.customer_name, ref: form.invoice_ref, title: form.title,
      title_or_ref: form.title || form.invoice_ref, total: formatCurrency(form.total),
    })
    window.open(buildWhatsappLink(phone, message), '_blank', 'noopener')
  }

  async function handleSendReceiptEmail() {
    setSendingEmail(true)
    setError(null)
    try {
      const pdfBase64 = await invoicePdfBase64(form, lineItems, technicians)
      await sendInvoiceReceiptEmail(id, pdfBase64)
      fetchInvoiceEvents(id).then(setEvents).catch(() => {})
    } catch (err) {
      setError(err.message || 'Failed to send receipt email')
    } finally {
      setSendingEmail(false)
    }
  }

  async function handleMarkRefunded() {
    setActionBusy(true)
    setError(null)
    try {
      await markInvoiceRefunded(id, refundReason)
      setShowRefund(false)
      setRefundReason('')
      load()
    } catch (err) {
      setError(err.message || 'Failed to mark invoice refunded')
    } finally {
      setActionBusy(false)
    }
  }

  async function handleMarkDisputed() {
    setActionBusy(true)
    setError(null)
    try {
      await markInvoiceDisputed(id, 'Marked disputed from invoice page')
      load()
    } catch (err) {
      setError(err.message || 'Failed to mark invoice disputed')
    } finally {
      setActionBusy(false)
    }
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      await deleteInvoice(id)
      navigate('/finance/invoices/draft')
    } catch (err) {
      setError(err.message || 'Failed to delete invoice')
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  if (loading) return <PageContainer><p className="text-sm text-gray-400 mt-8">Loading invoice…</p></PageContainer>
  if (!form)   return <PageContainer><p className="text-sm text-red-500 mt-8">{error || 'Invoice not found.'}</p></PageContainer>

  const ro = !editing

  return (
    <PageContainer>

      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <img src="/branding/logo.png" alt="Savvy Civils and Plumbing" className="h-10 w-auto" />
          <div>
            <h1 className="text-xl font-bold text-gray-900">{form.title || 'Invoice'}</h1>
            <p className="text-sm text-gray-500 mt-0.5">Ref: <span className="font-mono">{form.invoice_ref || '—'}</span></p>
          </div>
        </div>
        <div className="flex gap-2">
          {editing ? (
            <Fragment key="editing-actions">
              <button type="submit" form="invoice-detail-form" disabled={saving}
                className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors">
                {saving ? 'Saving…' : '💾 Save'}
              </button>
              <button type="button" onClick={() => { setEditing(false); setError(null); load() }}
                className="px-4 py-2 rounded text-sm font-medium border border-gray-300 text-gray-600 hover:bg-gray-50 transition-colors">
                Cancel
              </button>
            </Fragment>
          ) : (
            <Fragment key="view-actions">
              {editRule.canEdit ? (
                <button type="button" onClick={() => setEditing(true)}
                  className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-blue-700 transition-colors">
                  ✏️ Edit
                </button>
              ) : <EditLockedNote reason={editRule.reason} />}
              <button type="button" onClick={() => previewInvoicePdf(form, lineItems, technicians)}
                title="Opens the invoice as the customer will receive it"
                className="flex items-center justify-center gap-1.5 bg-gray-100 text-gray-700 px-3 py-2 rounded text-sm font-semibold hover:bg-gray-200 transition-colors">
                <Eye size={16} /> Preview Invoice
              </button>
              {form.job_id && !form.jobs?.archived_at && (
                <button type="button" onClick={() => navigate(`/jobs/${form.job_id}`)}
                  title="Open the job this invoice was created from"
                  className="bg-teal-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-teal-700 transition-colors">
                  ↩ View Source Job
                </button>
              )}
              <button type="button" onClick={() => downloadInvoicePdf(form, lineItems, technicians)}
                className="bg-gray-700 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-gray-800 transition-colors">
                ⬇ Download PDF
              </button>
            </Fragment>
          )}
          <button type="button" onClick={() => navigate(-1)}
            className="bg-blue-500 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-blue-600 transition-colors">
            ← Back
          </button>
          <button type="button" onClick={() => setConfirmDelete(true)}
            className="bg-red-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-red-700 transition-colors">
            🗑 Delete
          </button>
        </div>
      </div>

      <div className="mb-4 flex items-center gap-3 flex-wrap">
        <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold ${STATUS_COLORS[form.status] ?? 'bg-gray-100 text-gray-600'}`}>
          {STATUS_LABELS[form.status] ?? form.status}
        </span>
        {PAYMENT_STATUS_LABELS[form.payment_status] && (
          <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold ${PAYMENT_STATUS_COLORS[form.payment_status]}`}>
            {PAYMENT_STATUS_LABELS[form.payment_status]}
          </span>
        )}
        {form.payment_method && (
          <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold ${METHOD_COLORS[form.payment_method] ?? 'bg-gray-100 text-gray-600'}`}>
            {form.payment_method}
          </span>
        )}
        {form.job_id ? (
          form.jobs?.archived_at ? (
            <span className="text-xs text-gray-500">Source job {form.jobs?.job_ref || ''} has been deleted (see Archives)</span>
          ) : (
            <button onClick={() => navigate(`/jobs/${form.job_id}`)} className="text-xs text-teal-600 hover:underline">
              ↩ Converted from Job {form.jobs?.job_ref || ''} →
            </button>
          )
        ) : (
          <span className="text-xs text-gray-400">Manual invoice — not created from a job</span>
        )}
        {form.payment_status === 'paid' && (
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={handleSendReceiptWhatsapp}
              className="bg-[#25D366] text-white px-4 py-1.5 rounded text-sm font-semibold hover:opacity-90 transition-colors">
              📲 Send Receipt
            </button>
            <button type="button" onClick={handleSendReceiptEmail} disabled={sendingEmail || !form.customers?.email}
              title={!form.customers?.email ? 'This customer has no email address on file' : ''}
              className="bg-blue-600 text-white px-4 py-1.5 rounded text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors">
              {sendingEmail ? 'Sending…' : '✉️ Email Receipt'}
            </button>
            <button type="button" onClick={() => setShowRefund(true)}
              className="bg-amber-100 text-amber-700 px-4 py-1.5 rounded text-sm font-semibold hover:bg-amber-200 transition-colors">
              Mark Refunded
            </button>
            <button type="button" onClick={handleMarkDisputed} disabled={actionBusy}
              className="bg-amber-100 text-amber-700 px-4 py-1.5 rounded text-sm font-semibold hover:bg-amber-200 disabled:opacity-50 transition-colors">
              Mark Disputed
            </button>
          </div>
        )}
      </div>

      {justCreated && (
        <div className="bg-teal-50 border border-teal-200 text-teal-800 text-sm px-4 py-3 rounded mb-4 flex items-start justify-between gap-3">
          <span>
            ✅ Invoice created from this job’s Materials — {lineItems.length} line{lineItems.length === 1 ? '' : 's'}, {formatCurrency(form.total)} including tax.
            Use <span className="font-semibold">Preview Invoice</span> to check it, then send it to the customer below.
          </span>
          <button type="button" onClick={() => setJustCreated(false)} className="text-teal-600 hover:text-teal-800 text-lg leading-none">×</button>
        </div>
      )}

      {ro && <InvoiceMoneyBox key={moneyKey} invoice={form} onChanged={load} />}

      {/* Send to Xero (admins); the Sage box shows only until Xero is set up.
          Hidden while editing, so it always sends the saved invoice. */}
      {ro && <XeroInvoiceBox invoice={form} onChanged={refreshStatus} fallback={<SageInvoiceBox invoice={form} />} />}

      {/* Send to customer — available for drafts too: an admin-created invoice
          starts as a draft, and sending it is what makes it live. Hidden while
          editing, since the link is built from the saved total, not unsaved lines. */}
      {ro && form.payment_status !== 'paid' && !['paid', 'cancelled'].includes(form.status) && (
        <div className="bg-white border border-gray-200 rounded-xl p-4 mb-4 space-y-3">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="mr-auto min-w-0">
              <h2 className="text-sm font-bold text-gray-800">Send to customer</h2>
              <p className="text-xs text-gray-500">
                {form.status === 'draft' && 'This invoice is still a draft — sending a payment link marks it Outstanding. '}
                {customerPhone
                  ? `WhatsApp goes to ${customerPhone}.`
                  : 'No mobile number on file — you’ll pick the contact in WhatsApp.'}
                {form.jobs?.payment_type && ` Customer chose on site: ${form.jobs.payment_type}.`}
              </p>
            </div>
            {Number(form.total) > 0 && (
              <div className="flex gap-2 flex-wrap">
                <button type="button" onClick={handleSendWhatsapp} disabled={sending || copying}
                  className="bg-[#25D366] text-white px-4 py-1.5 rounded text-sm font-semibold hover:opacity-90 disabled:opacity-50 transition-colors">
                  {sending ? 'Preparing…' : '📲 Send via WhatsApp'}
                </button>
                <button type="button" onClick={handleCopyLink} disabled={sending || copying}
                  className="bg-blue-600 text-white px-4 py-1.5 rounded text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors">
                  {copying ? 'Generating…' : '🔗 Copy Payment Link'}
                </button>
                <button type="button" onClick={handlePreviewPayment} disabled={paying}
                  title="Opens the checkout page in a new tab, exactly as the customer will see it. Don’t complete it — against the live PayFast gateway that takes a real payment."
                  className="bg-gray-100 text-gray-700 px-4 py-1.5 rounded text-sm font-semibold hover:bg-gray-200 disabled:opacity-50 transition-colors">
                  {paying ? 'Opening…' : '👁 Preview Payment Page'}
                </button>
              </div>
            )}
          </div>
          {Number(form.total) <= 0 && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded px-3 py-2">
              This invoice has no priced items, so there is nothing to charge yet. Add line items with <span className="font-semibold">Edit</span>
              {form.job_id && <>, or add them on the job’s Materials tab and use <span className="font-semibold">Refresh from job Materials</span> below</>}.
            </p>
          )}
          {paymentLink && (
            <div className="space-y-1">
              <p className="text-xs text-gray-500">{linkCopied ? '✓ Copied to clipboard. Payment link:' : 'Payment link (copy it from here):'}</p>
              <input readOnly value={paymentLink} onFocus={e => e.target.select()} className={`${inputCls} font-mono text-xs`} />
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded mb-4">
          {error}
        </div>
      )}

      <form id="invoice-detail-form" onSubmit={handleSave} className="space-y-6">
        <div className="grid grid-cols-2 gap-6">
          <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-3">
            <h2 className="text-sm font-bold text-blue-600 pb-2 border-b border-gray-100">Invoice Details</h2>

            <Field label="Status">
              {ro
                ? <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[form.status] ?? 'bg-gray-100 text-gray-600'}`}>{STATUS_LABELS[form.status] ?? form.status}</span>
                : <select value={form.status} onChange={e => set('status', e.target.value)} className={inputCls}>
                    {STATUSES.map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                  </select>
              }
            </Field>

            <Field label="Payment Method">
              {form.payfast_payment_id
                ? <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium ${METHOD_COLORS.PayFast}`} title="Confirmed by PayFast's webhook — not editable.">PayFast</span>
                : ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.payment_method || '—'}</p>
                  : <select value={form.payment_method || ''} onChange={e => set('payment_method', e.target.value)} className={inputCls}>
                      <option value="">— Not recorded —</option>
                      {paymentMethods(form.payment_method).map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
              }
            </Field>

            <Field label="Customer">
              {ro
                ? <p className="py-1.5 text-sm text-gray-800">{form.customers?.customer_name || '—'}</p>
                : <CustomerPicker value={form.customer_id || ''} onChange={id => set('customer_id', id)} emptyLabel="— None —" className={inputCls} />
              }
            </Field>

            <Field label="Title">
              {ro
                ? <p className="py-1.5 text-sm text-gray-800">{form.title || '—'}</p>
                : <input value={form.title || ''} onChange={e => set('title', e.target.value)} className={inputCls} />
              }
            </Field>

            <Field label="Issue Date">
              {ro
                ? <p className="py-1.5 text-sm text-gray-800">{formatDate(form.issue_date)}</p>
                : <input type="date" value={form.issue_date || ''} onChange={e => set('issue_date', e.target.value)} className={inputCls} />
              }
            </Field>

            <Field label="Due Date">
              {ro
                ? <p className="py-1.5 text-sm text-gray-800">{formatDate(form.due_date)}</p>
                : <input type="date" value={form.due_date || ''} onChange={e => set('due_date', e.target.value)} className={inputCls} />
              }
            </Field>
          </div>

          <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-3">
            <h2 className="text-sm font-bold text-blue-600 pb-2 border-b border-gray-100">Site Address</h2>

            <Field label="Address">
              {ro
                ? <p className="py-1.5 text-sm text-gray-800 whitespace-pre-line">{form.site_address || '—'}</p>
                : <textarea rows={2} value={form.site_address || ''} onChange={e => set('site_address', e.target.value)} className={`${inputCls} resize-none`} />
              }
            </Field>

            <Field label="City">
              {ro
                ? <p className="py-1.5 text-sm text-gray-800">{form.site_city || '—'}</p>
                : <input value={form.site_city || ''} onChange={e => set('site_city', e.target.value)} className={inputCls} />
              }
            </Field>

            <Field label="County">
              {ro
                ? <p className="py-1.5 text-sm text-gray-800">{form.site_county || '—'}</p>
                : <input value={form.site_county || ''} onChange={e => set('site_county', e.target.value)} className={inputCls} />
              }
            </Field>

            <Field label="Postcode">
              {ro
                ? <p className="py-1.5 text-sm text-gray-800">{form.site_postcode || '—'}</p>
                : <input value={form.site_postcode || ''} onChange={e => set('site_postcode', e.target.value)} className={inputCls} />
              }
            </Field>
          </div>
        </div>

        {technicians.length > 0 && (
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="text-sm font-bold text-blue-600 uppercase tracking-wider border-b border-gray-100 pb-2 mb-3">
              Technicians
            </h2>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                  <th className="text-left pb-2">Technician</th>
                  <th className="text-left pb-2">Appointed Start</th>
                  <th className="text-left pb-2">Started</th>
                  <th className="text-left pb-2">Finished</th>
                </tr>
              </thead>
              <tbody>
                {technicians.map((t, i) => (
                  <tr key={i} className="border-t border-gray-50">
                    <td className="py-1.5 flex items-center gap-2">
                      <Avatar name={t.technician_name} color={t.color || '#3B82F6'} url={t.avatar_url} size={20} />
                      {t.technician_name}
                    </td>
                    <td className="py-1.5 text-gray-600">{formatDateTime(t.scheduled_start) || '—'}</td>
                    <td className="py-1.5 text-gray-600">{formatDateTime(t.actual_start) || '—'}</td>
                    <td className="py-1.5 text-gray-600">{formatDateTime(t.actual_end) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {ro ? (
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <div className="flex items-center justify-between border-b border-gray-100 pb-2 mb-3 gap-3 flex-wrap">
              <h2 className="text-sm font-bold text-blue-600 uppercase tracking-wider">Line Items</h2>
              {form.status === 'draft' && form.job_id && (
                confirmRefresh ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-gray-600">Replace these lines with the job’s Materials?</span>
                    <button type="button" onClick={handleRefreshFromJob} disabled={actionBusy}
                      className="bg-amber-600 text-white px-3 py-1 rounded font-semibold hover:bg-amber-700 disabled:opacity-50 transition-colors">
                      {actionBusy ? 'Refreshing…' : 'Yes, replace'}
                    </button>
                    <button type="button" onClick={() => setConfirmRefresh(false)}
                      className="px-3 py-1 rounded border border-gray-300 text-gray-600 hover:bg-gray-50 transition-colors">
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setConfirmRefresh(true)}
                    title="Use this if you changed the job’s Materials after creating the invoice"
                    className="text-xs font-medium text-blue-600 hover:text-blue-800 border border-blue-200 hover:border-blue-400 px-3 py-1 rounded transition-colors">
                    ↻ Refresh from job Materials
                  </button>
                )
              )}
            </div>
            {lineItems.length === 0 ? (
              <p className="text-sm text-gray-400 py-2">No line items.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                    <th className="text-left pb-2">Description</th>
                    <th className="text-right pb-2 w-20">Qty</th>
                    <th className="text-left pb-2 w-20">Unit</th>
                    <th className="text-right pb-2 w-28">Unit Price</th>
                    <th className="text-right pb-2 w-20">Tax %</th>
                    <th className="text-right pb-2 w-28">Line Total</th>
                  </tr>
                </thead>
                <tbody>
                  {lineItems.map((it, i) => (
                    <tr key={i} className="border-t border-gray-50">
                      <td className="py-1.5">{it.description}</td>
                      <td className="py-1.5 text-right">{it.quantity}</td>
                      <td className="py-1.5">{it.unit}</td>
                      <td className="py-1.5 text-right">{formatCurrency(it.unit_price)}</td>
                      <td className="py-1.5 text-right">{it.tax_rate}%</td>
                      <td className="py-1.5 text-right font-medium">{formatCurrency((Number(it.quantity) || 0) * (Number(it.unit_price) || 0))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="flex justify-end pt-3 mt-3 border-t border-gray-100">
              <div className="w-56 space-y-1 text-sm">
                <div className="flex justify-between text-gray-600"><span>Subtotal</span><span>{formatCurrency(form.subtotal)}</span></div>
                <div className="flex justify-between text-gray-600"><span>Tax</span><span>{formatCurrency(form.tax_total)}</span></div>
                <div className="flex justify-between font-bold text-gray-900 pt-1 border-t border-gray-100"><span>Total</span><span>{formatCurrency(form.total)}</span></div>
              </div>
            </div>
          </div>
        ) : (
          <LineItemsEditor items={lineItems} catalogue={catalogue} onChange={setLineItems} onCatalogueItemCreated={reloadCatalogue} />
        )}

        <div className="grid grid-cols-2 gap-6">
          <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-2">
            <h2 className="text-sm font-bold text-blue-600 uppercase tracking-wider border-b border-gray-100 pb-2">Notes</h2>
            {ro
              ? <p className="text-sm text-gray-800 whitespace-pre-line">{form.notes || '—'}</p>
              : <textarea rows={3} value={form.notes || ''} onChange={e => set('notes', e.target.value)} className={inputCls + ' resize-none'} />
            }
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-2">
            <h2 className="text-sm font-bold text-blue-600 uppercase tracking-wider border-b border-gray-100 pb-2">Terms</h2>
            {ro
              ? <p className="text-sm text-gray-800 whitespace-pre-line">{form.terms || '—'}</p>
              : <textarea rows={12} value={form.terms || ''} onChange={e => set('terms', e.target.value)} className={inputCls + ' resize-y'} />
            }
          </div>
        </div>
      </form>

      {events.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-5 mt-6">
          <h2 className="text-sm font-bold text-blue-600 uppercase tracking-wider border-b border-gray-100 pb-2 mb-3">Payment History</h2>
          <div className="space-y-2">
            {events.map(ev => (
              <div key={ev.id} className="flex items-start justify-between text-sm border-b border-gray-50 pb-2 last:border-0 last:pb-0">
                <div>
                  <span className="font-medium text-gray-800">{EVENT_LABELS[ev.event_type] || ev.event_type}</span>
                  {ev.detail && <span className="text-gray-500"> — {ev.detail}</span>}
                  {ev.actor_name && <span className="text-gray-400"> · {ev.actor_name}</span>}
                </div>
                <span className="text-gray-400 whitespace-nowrap ml-3">{formatDateTime(ev.created_at)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {showRefund && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6 space-y-4">
            <h3 className="text-base font-bold text-gray-900">Mark Invoice Refunded?</h3>
            <p className="text-sm text-gray-600">
              This records the refund in Savvy Works for your own tracking — it does <span className="font-semibold">not</span> process the refund in PayFast. Issue the actual refund from your PayFast dashboard first.
            </p>
            <textarea rows={2} value={refundReason} onChange={e => setRefundReason(e.target.value)}
              placeholder="Reason (optional)" className={inputCls + ' resize-none'} />
            <div className="flex gap-3 pt-1">
              <button type="button" onClick={handleMarkRefunded} disabled={actionBusy}
                className="flex-1 bg-amber-600 text-white py-2 rounded text-sm font-semibold hover:bg-amber-700 disabled:opacity-50 transition-colors">
                {actionBusy ? 'Saving…' : 'Confirm Refunded'}
              </button>
              <button type="button" onClick={() => setShowRefund(false)}
                className="flex-1 border border-gray-300 text-gray-600 py-2 rounded text-sm font-medium hover:bg-gray-50 transition-colors">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6 space-y-4">
            <h3 className="text-base font-bold text-gray-900">Delete Invoice?</h3>
            <p className="text-sm text-gray-600">
              This will permanently delete <span className="font-semibold">{form.title || form.invoice_ref}</span> and cannot be undone.
            </p>
            <div className="flex gap-3 pt-1">
              <button type="button" onClick={handleDelete} disabled={deleting}
                className="flex-1 bg-red-600 text-white py-2 rounded text-sm font-semibold hover:bg-red-700 disabled:opacity-50 transition-colors">
                {deleting ? 'Deleting…' : 'Yes, Delete'}
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)}
                className="flex-1 border border-gray-300 text-gray-600 py-2 rounded text-sm font-medium hover:bg-gray-50 transition-colors">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

    </PageContainer>
  )
}
