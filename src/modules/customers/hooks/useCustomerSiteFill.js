import { useRef } from 'react'
import { fetchCustomer } from '../services/customerService'

// The customer's saved address, as a quote's / invoice's Site Address fields.
const siteFromCustomer = c => ({
  site_address: c?.address || '',
  site_city: c?.city || '',
  site_county: c?.county || '',
  site_postcode: c?.postcode || '',
})
export const BLANK_SITE = siteFromCustomer(null)

// For new quotes and invoices: picking a customer fills Site Address from
// their details. An address typed by hand is kept; one filled in from the
// previous customer is replaced. Returns selectCustomer(id, customer?) — pass
// the customer when it's already loaded (e.g. just created).
export function useCustomerSiteFill(setForm, onError) {
  // What the last customer filled in, and who was picked last.
  const filledSite = useRef(BLANK_SITE)
  const pickedCustomer = useRef('')

  function fillSite(customer) {
    const site = siteFromCustomer(customer)
    const previous = filledSite.current
    filledSite.current = site
    setForm(prev => {
      const typed = Object.keys(site).some(k => prev[k] !== previous[k])
      const blank = Object.keys(site).every(k => !prev[k].trim())
      return typed && !blank ? prev : { ...prev, ...site }
    })
  }

  return async function selectCustomer(id, customer = null) {
    pickedCustomer.current = id
    setForm(prev => ({ ...prev, customer_id: id }))
    try {
      const details = customer ?? (id ? await fetchCustomer(id) : null)
      // A slow reply for an earlier pick must not overwrite the newer one.
      if (pickedCustomer.current === id) fillSite(details)
    } catch (err) {
      if (pickedCustomer.current === id) onError(`Could not load the customer's address: ${err.message}`)
    }
  }
}
