// Defaults for Settings › General Settings › Document Templates. They
// reproduce the quote / invoice / purchase order PDFs as they were before
// templates became editable.
//
// Standard T&Cs use a tiny markup, one paragraph per line:
//   # Heading        bold heading
//   ## Heading       bold, underlined heading
//   ! Paragraph      paragraph in red
//   anything else    normal paragraph
//   blank line       extra space

export const INVOICE_STANDARD_TERMS = "Savvy Civils and Plumbing has implemented various protective measures to combat the spread of the Covid-19 virus. All employees have received training on how to implement these measures. We also implemented a Covid-19 Health and Safety Policy, and a zero-tolerance attitude is adopted by the policy by any employee. Savvy Civils and Plumbing has taken all reasonable steps to protect both our employees and clients from the spread of the COVID-19 virus. Considering the aforesaid in consideration, we do not accept any liability should the virus be contracted by any client, and all clients indemnify Savvy Civils and Plumbing insofar as it may be necessary.\n\n# 30-day Warranty on Workmanship\nOur limited labour warranty in regard to correcting defects in our workmanship is 30 days. We Do Not Do Callouts on Defective Repairs. If a fault is owing to a manufacturer's defect, however, our labour is covered for just 30 days. There is no warranty against faults that may occur, or against incidental damages. Parts carry the manufacturer's warranty, which is usually 30-90 days dependent on the manufacturer.\nNo guarantee on any electronic parts e.g., transformers, daylight cells, geyser thermostats, stove thermostats, surge arrestors, or any damage caused by nature i.e. lightning damage and/or power surges. As well as drain, basin, shower, and toilet blockages. The Company takes absolutely no responsibility for any damages caused by faulty factory parts.\nKwikot will be responsible for the geyser parts, element, thermostat, safety valve, vacuum breakers and pressure valves for one year.\n\n# Terms:\n! To manage volatile global fuel prices, Savvy Holdings Group is transitioning from a flat-rate call-out fee to a combined travel-cost model. New Billing Structure Every service visit will now be invoiced based on two components: Standard Call-Out Fee: A base charge for the service request. Running Travel Charge: A per-kilometer (km) rate calculated from the nearest operational base to the site and back. Calculations: Distances are determined using standard mapping systems to ensure fair and transparent pricing. This is a temporary measure. We will revert to our standard fee structure once fuel markets stabilize. Acceptance of any quote or service booking constitutes agreement to these adjusted terms. This adjustment allows us to maintain high service standards and operational sustainability despite rising transport overheads. Please note terms are strictly COD, EFT is accepted provided that proof of payment is received before the electrician and/or plumber leaves the site via SMS confirmation or email. Our Plumber/Electrician will not leave the premises until full payment/POP has been made/received. If payment is delayed/withheld there will be a standing time charge of R650 per hour. All Clients paying through EFT Facilities need to provide an address where the job was done or a job number. All material installed stays the property of the Company until such time that the account is settled in full. In the event that the account is not settled as per our COD terms, all material will be removed, and the Client will be held responsible for the labour to install and to remove, as well as all legal costs.\n! Kindly note all general maintenance payments are to be paid immediately after the work is done. Please note that a 2.5% interest will be charged on outstanding invoices older than 30 days for account customers. All clients who fail to pay will be put on the Accountability Systems as Default Payer which is linked to the Credit Bureau."

// Also copied (with INVOICE_STANDARD_TERMS) into supabase/functions/_shared/invoiceEmailDefaults.ts for the invoice email.
export const DEFAULT_BANKING = 'Savvy Civils & Plumbing (Pty) Ltd\nCapitec Business Account\nAccount: 1055 466 843\nBranch Code: 450 105'

const shared = {
  showLogo: true,
  showBadges: true,
  showStatus: true,
  showTaxColumn: true,
  showNotes: true,
  showPageNumbers: false,
  tableFill: '#f5f5f5',
  headingColor: '#646464',
  footer: '',
  defaultNotes: '',
  defaultTerms: '',
  termsEnabled: false,
  termsText: '',
  showBanking: false,
}

export const DOCUMENT_DEFAULTS = {
  quote: {
    ...shared,
    title: 'QUOTATION',
    partyHeading: 'CUSTOMER',
    detailsHeading: 'QUOTE DETAILS',
  },
  invoice: {
    ...shared,
    title: 'INVOICE',
    partyHeading: 'BILL TO',
    detailsHeading: 'INVOICE DETAILS',
    showTechnicians: true,
    termsEnabled: true,
    termsText: INVOICE_STANDARD_TERMS,
    showBanking: true,
  },
  purchaseOrder: {
    ...shared,
    title: 'Purchase Order',
    partyHeading: '',
    detailsHeading: '',
    showBadges: false,
    showStatus: false,
    showPageNumbers: true,
  },
}

export const DOCUMENT_LABELS = { quote: 'Quote', invoice: 'Invoice', purchaseOrder: 'Purchase Order' }
