import { useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { createCustomer } from '../services/customerService'
import EmailsInput from '../../../shared/components/EmailsInput'
import { DEFAULT_CURRENCY } from '../../../shared/constants/currencies'
import { DEFAULT_COUNTRY } from '../../../shared/constants/countries'
import { SA_PROVINCES } from '../../../shared/constants/regions'

const inputCls = 'w-full px-3 py-2 text-sm rounded border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'

function Field({ label, required, span, children }) {
  return (
    <div className={span ? 'col-span-2' : ''}>
      <label className="block text-xs font-medium text-gray-500 mb-1">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      {children}
    </div>
  )
}

// Quick-add a customer without leaving the page (e.g. a new invoice). The
// everyday fields only; the rest can be filled in on the customer's own page.
// The saved customer is handed back so the caller can select it.
export default function NewCustomerModal({ onCreated, onClose }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [form, setForm] = useState({
    customer_name: '', contact_name: '', email: '', telephone: '', mobile: '',
    vat_no: '', address: '', city: '', county: '', postcode: '',
  })

  const set = (field, value) => setForm(prev => ({ ...prev, [field]: value }))
  const text = (field, props = {}) => (
    <input value={form[field]} onChange={e => set(field, e.target.value)} className={inputCls} {...props} />
  )

  async function handleSubmit(e) {
    e.preventDefault()
    // The modal sits inside the page's own form; don't submit that too.
    e.stopPropagation()
    setSaving(true)
    setError(null)
    try {
      const filled = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() || null]))
      if (!filled.customer_name) throw new Error('Please enter the customer name.')
      const customer = await createCustomer({
        ...filled,
        status: 'active',
        country: DEFAULT_COUNTRY,
        currency: DEFAULT_CURRENCY,
        payment_terms: '30 days',
      })
      onCreated(customer)
      onClose()
    } catch (err) {
      setError(err.message || 'Failed to save customer')
      setSaving(false)
    }
  }

  // Portalled to <body>: nested forms are invalid HTML.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form onSubmit={handleSubmit}
        className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="font-semibold text-gray-900">New customer</h2>
            <p className="text-xs text-gray-500 mt-0.5">Saved to Customers and selected here</p>
          </div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="px-5 py-4 grid grid-cols-2 gap-3">
          <Field label="Customer / Company Name" required span>{text('customer_name', { required: true, autoFocus: true })}</Field>
          <Field label="Contact Name">{text('contact_name')}</Field>
          <Field label="VAT / Tax No.">{text('vat_no')}</Field>
          <Field label="Email" span>
            <EmailsInput value={form.email} onChange={v => set('email', v)} className={inputCls} />
          </Field>
          <Field label="Telephone">{text('telephone', { type: 'tel' })}</Field>
          <Field label="Mobile">{text('mobile', { type: 'tel' })}</Field>
          <Field label="Address" span>
            <textarea rows={2} value={form.address} onChange={e => set('address', e.target.value)}
              className={inputCls + ' resize-none'} />
          </Field>
          <Field label="City">{text('city')}</Field>
          <Field label="Province">
            <select value={form.county} onChange={e => set('county', e.target.value)} className={inputCls}>
              <option value="">— Select Province —</option>
              {SA_PROVINCES.map(p => <option key={p}>{p}</option>)}
            </select>
          </Field>
          <Field label="Postcode">{text('postcode')}</Field>

          {error && (
            <div className="col-span-2 bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">{error}</div>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 rounded-lg">Cancel</button>
          <button type="submit" disabled={saving}
            className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50">
            {saving ? 'Saving…' : 'Save & select'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
