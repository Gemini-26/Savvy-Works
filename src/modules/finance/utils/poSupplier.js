import { normalizePhone } from '../../../shared/utils/phone'

// The supplier's details as this purchase order keeps them
// (purchase_orders.supplier_*), and where each comes from on the supplier.
export const PO_SUPPLIER_FIELDS = {
  supplier_contact_name: 'contact_name',
  supplier_address:      'address',
  supplier_city:         'city',
  supplier_county:       'county',
  supplier_postcode:     'postcode',
  supplier_phone:        'phone',
  supplier_mobile:       'mobile',
  supplier_email:        'email',
}

// What picking a supplier (or clearing it) sets on the PO: its id and name,
// and every detail box filled from the suppliers list, ready to be edited.
export function supplierPatch(supplier) {
  const patch = { supplier_id: supplier?.id || null, supplier_name: supplier?.name || '' }
  for (const [poField, supplierField] of Object.entries(PO_SUPPLIER_FIELDS)) patch[poField] = supplier?.[supplierField] || ''
  // "12 Main Rd, Sebenza" on the supplier: one line each, the way it prints.
  patch.supplier_address = patch.supplier_address.split(/\s*,\s*/).filter(Boolean).join('\n')
  return patch
}

// The PO's supplier details ready to save: blanks as null, phones in the app's format.
export function supplierDetailsForSave(form) {
  const out = {}
  for (const f of Object.keys(PO_SUPPLIER_FIELDS)) {
    const v = (form[f] ?? '').toString().trim()
    out[f] = v ? (f === 'supplier_phone' || f === 'supplier_mobile' ? normalizePhone(v) : v) : null
  }
  return out
}

// The supplier details to show or print for a PO: its own copy, or what the
// supplier has on file for an old PO that never got a copy. (Once a PO has
// any detail of its own, a box left empty stays empty on the PDF.)
export function poSupplier(po) {
  const own = Object.keys(PO_SUPPLIER_FIELDS).some(f => po[f])
  const out = { name: po.supplier_name || po.suppliers?.name || '' }
  for (const [poField, supplierField] of Object.entries(PO_SUPPLIER_FIELDS)) {
    out[supplierField] = (own ? po[poField] : po.suppliers?.[supplierField]) || ''
  }
  return out
}
