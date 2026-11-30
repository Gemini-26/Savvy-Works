import { getSettings } from '../../modules/settings/settingsStore'
import { JOB_TYPES } from './jobTypes'
import { PAYMENT_TYPES } from './paymentTypes'
import { ITEM_UNITS } from './itemTypes'

// Drop-down choices from Settings › General Settings › Drop-down Choices, with
// the built-in lists as a fallback if an admin empties one.
//
// Pass the record's current value to keep it in the list even after it has
// been removed from the settings — otherwise the <select> would quietly show
// (and save) the first choice instead.
function pick(list, fallback, current) {
  const base = Array.isArray(list) && list.length ? list : fallback
  return current && !base.includes(current) ? [...base, current] : base
}

export const jobTypes = current => pick(getSettings().dropdowns.jobTypes, JOB_TYPES, current)
export const paymentTypes = current => pick(getSettings().dropdowns.paymentTypes, PAYMENT_TYPES, current)
// Invoices / POs: never "Payment Link" — that one is set by PayFast itself.
export const paymentMethods = current => paymentTypes(current).filter(t => t !== 'Payment Link' || t === current)
export const itemUnits = current => pick(getSettings().dropdowns.itemUnits, ITEM_UNITS, current)

export const defaultVatRate = () => getSettings().pricing.vatRate
