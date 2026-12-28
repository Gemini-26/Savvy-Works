import { useState } from 'react'
import { useSuppliers } from '../../../shared/hooks/useSuppliers'
import { createSupplier } from '../services/supplierService'
import EmailsInput from '../../../shared/components/EmailsInput'
import { supplierPatch } from '../utils/poSupplier'

const inputCls = 'w-full px-3 py-2 text-sm rounded border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'
const labelCls = 'block text-xs font-medium text-gray-500 mb-1'

const emptyDraft = { name: '', contact_name: '', email: '', phone: '', mobile: '', address: '', city: '', county: '', postcode: '' }

// Supplier on a Purchase Order: pick one from the suppliers list (or add a
// new one with "+") and its contact, address, phones and email are filled
// in below. Those boxes belong to this PO — change them for this order and
// the supplier's own record stays as it is.
//
// value: the PO form (supplier_id, supplier_name, supplier_*); onChange(patch).
export default function SupplierField({ value, onChange }) {
  const { suppliers, loading, reload } = useSuppliers()
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState(emptyDraft)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const supplierId = value.supplier_id
  const listed = suppliers.some(s => s.id === supplierId)

  function setDraftField(field, v) {
    setDraft(prev => ({ ...prev, [field]: v }))
  }

  async function handleCreate() {
    if (!draft.name.trim()) {
      setError('Supplier name is required.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const supplier = await createSupplier(draft)
      await reload()
      onChange(supplierPatch(supplier))
      setCreating(false)
      setDraft(emptyDraft)
    } catch (err) {
      setError(err.message || 'Failed to create supplier')
    } finally {
      setSaving(false)
    }
  }

  if (creating) {
    return (
      <div className="border border-gray-200 rounded p-3 space-y-2 bg-gray-50">
        <p className="text-xs font-semibold text-gray-600">New Supplier</p>
        {error && <p className="text-xs text-red-600">{error}</p>}
        <input placeholder="Supplier name" value={draft.name} onChange={e => setDraftField('name', e.target.value)} className={inputCls} />
        <input placeholder="Contact name" value={draft.contact_name} onChange={e => setDraftField('contact_name', e.target.value)} className={inputCls} />
        <div className="grid grid-cols-2 gap-2">
          <input placeholder="Telephone" value={draft.phone} onChange={e => setDraftField('phone', e.target.value)} className={inputCls} />
          <input placeholder="Mobile" value={draft.mobile} onChange={e => setDraftField('mobile', e.target.value)} className={inputCls} />
        </div>
        <EmailsInput placeholder="Email (separate several with a comma)" value={draft.email} onChange={v => setDraftField('email', v)} className={inputCls} />
        <input placeholder="Address" value={draft.address} onChange={e => setDraftField('address', e.target.value)} className={inputCls} />
        <div className="grid grid-cols-3 gap-2">
          <input placeholder="City" value={draft.city} onChange={e => setDraftField('city', e.target.value)} className={inputCls} />
          <input placeholder="Province" value={draft.county} onChange={e => setDraftField('county', e.target.value)} className={inputCls} />
          <input placeholder="Postcode" value={draft.postcode} onChange={e => setDraftField('postcode', e.target.value)} className={inputCls} />
        </div>
        <div className="flex gap-2 pt-1">
          <button type="button" onClick={handleCreate} disabled={saving} className="bg-blue-600 text-white px-3 py-1.5 rounded text-xs font-semibold hover:bg-blue-700 disabled:opacity-50">
            {saving ? 'Saving…' : 'Save Supplier'}
          </button>
          <button type="button" onClick={() => { setCreating(false); setError(null) }} className="px-3 py-1.5 rounded text-xs font-medium border border-gray-300 text-gray-600 hover:bg-gray-100">
            Cancel
          </button>
        </div>
      </div>
    )
  }

  const box = (field, label, props = {}) => (
    <div>
      <label className={labelCls}>{label}</label>
      <input value={value[field] || ''} onChange={e => onChange({ [field]: e.target.value })} className={inputCls} {...props} />
    </div>
  )

  return (
    <div className="space-y-3">
      <div>
        <label className={labelCls}>Supplier <span className="text-red-500">*</span></label>
        <div className="flex items-center gap-2">
          <select
            required
            value={supplierId || ''}
            onChange={e => onChange(supplierPatch(suppliers.find(s => s.id === e.target.value) || null))}
            className={inputCls}
          >
            <option value="">{loading ? 'Loading…' : 'Select Supplier'}</option>
            {/* A PO's supplier that is no longer active still shows by name. */}
            {supplierId && !listed && !loading && <option value={supplierId}>{value.supplier_name || 'Current supplier'}</option>}
            {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button type="button" onClick={() => setCreating(true)} title="New Supplier"
            className="shrink-0 w-9 h-9 flex items-center justify-center rounded border border-gray-300 text-gray-600 hover:bg-gray-100">
            +
          </button>
        </div>
      </div>

      {supplierId && (
        <>
          <p className="text-xs text-gray-400">Filled in from the supplier. Changes here are for this purchase order only.</p>
          {box('supplier_contact_name', 'Contact Name', { placeholder: 'Who the order is for' })}
          <div>
            <label className={labelCls}>Address</label>
            <textarea rows={3} value={value.supplier_address || ''} onChange={e => onChange({ supplier_address: e.target.value })}
              className={inputCls + ' resize-y'} placeholder="Street, area — one line each" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            {box('supplier_city', 'City')}
            {box('supplier_county', 'Province')}
            {box('supplier_postcode', 'Postcode')}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {box('supplier_phone', 'Telephone', { type: 'tel', placeholder: '011 123 4567' })}
            {box('supplier_mobile', 'Mobile', { type: 'tel', placeholder: '082 123 4567' })}
          </div>
          <div>
            <label className={labelCls}>Email</label>
            <EmailsInput value={value.supplier_email || ''} onChange={v => onChange({ supplier_email: v })} className={inputCls}
              placeholder="Email — separate several with a comma" />
          </div>
        </>
      )}
    </div>
  )
}
