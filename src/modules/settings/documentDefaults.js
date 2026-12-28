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

// Pre-filled into the Terms box of every new quote (editable per quote, and
// the default itself is editable in General Settings › Document Templates).
export const QUOTE_DEFAULT_TERMS = `6 Months Guarantee on Workmanship:
No guarantee on any electronic parts e.g. transformers, daylight cells, geyser thermostats, stove thermostats, surge arrestors, or any damage caused by nature i.e. lightning damage and/or power surges.  As well as drain, basin, shower and toilet blockages. The Company takes absolutely no responsibility for any damages caused by faulty factory parts. Kwikot will be responsible for the geyser parts, element, thermostat, safety valve, vacuum brakers and pressure valves for one year.

Terms:
Please note terms are strictly COD, EFT is accepted provided that a proof of payment is received before the electrician and/or plumber leaves the site via SMS confirmation or email. Our Plumber/Electrician will not leave the premises until full payment/POP has been made/received. If payment is delayed/witheld there will be a standing time charge of R650 per hour. All Clients paying through EFT Facilities need to provide their ID No. All material installed stays the property of the Company until such time that the account is settled in full. In the event that the account is not settled as per our COD terms, all material will be removed and the Client will be held responsible for the labour to install and to remove, as well as all legal costs.

70% Deposit required for all accepted quotations.

BOREHOLE DRILLING SAVVY CIVILS AND PLUMBING.  TERMS & CONDITIONS OF SALE SAVVY CIVILS AND PLUMBING hereinafter is referred to as the contractor. Hereinafter is referred to the customer  Any change or amendment or variation of whatsoever nature to the terms of this contract shall be reduced to writing and signed by both parties hereto.  Payment - Cash or EFT will be payable prior to the commencing of drilling. Deposit of 70% must be paid to secure your booking.  The contractor does not guarantee the interception of water nor can we determine the quality and quantity of the water, regardless by whom or whatsoever method the drilling point is determined.  In the event of water not being intercepted i.e. a dry hole the customer shall be liable to the contractor for the depth drilled.  Permission to drill rests with the customer.  In the event of the customer refusing to allow the contractor to proceed with the drilling once contract has been signed and agreed on the customer is liable for the costs involved.  The removal of the drilling mud and chips or dust is the responsibility of the customer.  Serviceability – Use is made of 80mm drill rods and 152mm drill bit in the drilling process and if after completion free rotation and up and down movement is obtained, the borehole will be accepted as serviceable.  If cavities or excessive clay is encountered and cannot be successfully cased off and drilling is terminated the customer remains liable for the cost of the drilling of the hole. If for any reason whatsoever the contractor has to come back due to intense clay or hard rock formation the customer is liable for the costs involved, to be discussed with customer.  In the event of geological subterranean movement, earth tremors or earthquakes which can cause complete or partial collapse of, or render the borehole unusable the contractor cannot beheld responsible for any direct or consequential loss that may result.  The parties’ consent to Magisterial Jurisdiction if any dispute arises through this agreement.  The customer shall be liable for costs incurred.

TERMS & CONDITIONS – SCOPE OF WORK & EXCLUSIONS

The quotation is strictly limited to the work, labour, materials and services specifically stated herein.

Any item, work, repair, material, labour or service not expressly stated in this quotation is deemed excluded and is not included in the quoted price.

Should additional work be identified, requested or become necessary during the course of the works, such work will be treated as a variation/additional work and will be separately quoted and/or invoiced. Where practical, client approval will be obtained prior to proceeding with additional chargeable work.

No responsibility or liability can be accepted for work, defects, conditions or items outside the quoted scope of work merely because they are identified or encountered by our technicians while attending the site.

Unforeseen or concealed conditions are not allowed for in the quotation, including but not limited to hidden defects, concealed pipework/cabling, structural defects, latent damage, existing non-compliant installations, inaccessible areas, or conditions that could not reasonably have been identified at the time of quotation.

Any additional work required as a result of such unforeseen conditions will constitute a variation and will be quoted and/or invoiced separately.

Acceptance of this quotation / Invoice constitutes acceptance of the above scope, exclusions and variation terms.

BANKING DETAILS
${DEFAULT_BANKING}`

// Pre-filled into the Terms box of every new invoice (editable per invoice, and
// in General Settings › Document Templates). An invoice carrying this text
// doesn't also get the standard T&Cs page — see termsAlreadyIn().
export const INVOICE_DEFAULT_TERMS = `Savvy Civils and Plumbing has implemented various protective measures to combat the spread of the Covid-19 virus. All employees have received training on how to implement these measures. We also implemented a Covid-19 Health and Safety Policy, and a zero-tolerance attitude is adopted for contravention of the policy by any employee. Savvy Civils and Plumbing has taken all reasonable steps to protect both our employees and clients from the spread of the COVID-19 virus. Considering the aforesaid in consideration, we do not accept any liability should the virus be contracted by any client, and all clients indemnify Savvy Civils and Plumbing insofar as it may be necessary.

30-day Warranty on Workmanship
Our limited labour warranty in regard to correcting defects in our workmanship is 30 days. We Do Not Do Callouts on Defective Repairs. If a part fails owing to a manufacturer's defect, however, our labour is covered for just 30 days. There is no warranty against additional or more extensive repairs, against any problems that may occur, or against incidental damages. Parts carry the manufacturer's warranty, which is usually 30-90 days dependent on the manufacturer.

No guarantee on any electronic parts e.g., transformers, daylight cells, geyser thermostats, stove thermostats, surge arrestors, or any damage caused by nature i.e. lightning damage and/or power surges. As well as drain, basin, shower, and toilet blockages. The Company takes absolutely no responsibility for any damages caused by faulty factory parts.

Kwikot will be responsible for the geyser parts, element, thermostat, safety valve, vacuum breakers and pressure valves for one year.

Terms:
To manage volatile global fuel prices, Savvy Holdings Group is transitioning from a flat-rate call-out fee to a combined travel-cost model.
New Billing Structure
Every service visit will now be invoiced based on two components:
Standard Call-Out Fee: A base charge for the service request.
Running Travel Charge: A per-kilometer (km) rate calculated from the nearest operational base to the site and back.
Calculations: Distances are determined using standard mapping systems to ensure fair and transparent pricing.
This is a temporary measure. We will revert to our standard fee structure once fuel markets stabilize.
Acceptance of any quote or service booking constitutes agreement to these adjusted terms.
This adjustment allows us to maintain high service standards and operational sustainability despite rising transport overheads.
Please note terms are strictly COD, EFT is accepted provided that proof of payment is received before the electrician and/or plumber leaves the site via SMS confirmation or email. Our Plumber/Electrician will not leave the premises until full payment/POP has been made/received. If payment is delayed/withheld there will be a standing time charge of R650 per hour. All Clients paying through EFT Facilities need to provide an address where the job was done or a job number. All material installed stays the property of the Company until such time that the account is settled in full. In the event that the account is not settled as per our COD terms, all material will be removed and the Client will be held responsible for the labour to install and to remove, as well as all legal costs.
Kindly note all general maintenance payments are to be paid immediately after the work is done.
Please note that a 2.5% interest will be charged on outstanding invoices older than 30 days for account customers.
All clients who fail to pay will be put on the Accountability Systems as Default Payer which is linked to the Credit Bureau.

BANKING DETAILS
${DEFAULT_BANKING}`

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
    defaultTerms: QUOTE_DEFAULT_TERMS,
  },
  invoice: {
    ...shared,
    title: 'INVOICE',
    partyHeading: 'BILL TO',
    detailsHeading: 'INVOICE DETAILS',
    defaultTerms: INVOICE_DEFAULT_TERMS,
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
