import { supabase } from '../../../lib/supabase'
import { lineItemRow } from '../../../shared/utils/lineItemRow'
import { replaceLineItems } from '../../../shared/services/lineItemsService'
import { nextInvoiceNumber } from '../../../shared/utils/generateDocumentNumber'
import { getCurrentProfile } from '../../../services/authService'
import { JOB_ASSIGNEES_SELECT, jobAssignees, jobIdsForStaffNamed } from '../../../shared/utils/assignees'
import { customerIdsMatching, buildFilters, keywordGroups } from '../../../shared/utils/listFilters'
import { getSettings } from '../../settings/settingsStore'

// Rows per page come from Settings › General Settings › Lists & Tables.
const pageSize = () => getSettings().lists.pageSize

// Everything the Keywords box and the search bar look through: every text
// field on the invoice, plus its customer, linked job and that job's staff,
// and its line items.
const INVOICE_KEYWORDS = {
  columns: [
    'invoice_ref', 'invoice_number', 'title', 'status', 'payment_status', 'payment_method',
    'site_address', 'site_city', 'site_county', 'site_postcode', 'notes', 'terms',
    'payfast_payment_id', 'payfast_m_payment_id', 'refund_reason',
  ],
  related: [
    { column: 'customer_id', lookup: ['customers', ['customer_name', 'email', 'telephone', 'mobile']] },
    { column: 'job_id',      lookup: ['jobs', ['job_ref', 'title']] },
    { column: 'job_id',      resolve: jobIdsForStaffNamed },
    { column: 'id',          lookup: ['invoice_items', ['description'], 'invoice_id'] },
  ],
}

const INVOICE_FILTERS = {
  invoiceRef:    { columns: ['invoice_ref', 'invoice_number'] },
  customer:      { column: 'customer_id', lookup: ['customers', ['customer_name', 'email', 'telephone', 'mobile']] },
  title:         { columns: ['title'] },
  siteAddress:   { columns: ['site_address', 'site_city', 'site_postcode'] },
  jobRef:        { column: 'job_id', lookup: ['jobs', ['job_ref']] },
  paymentRef:    { columns: ['payfast_payment_id', 'payfast_m_payment_id'] },
  keywords:      { type: 'keywords', ...INVOICE_KEYWORDS },
  status:        { column: 'status', type: 'multi' },
  paymentMethod: { column: 'payment_method', type: 'multi' },
  province:      { column: 'site_county', type: 'multi' },
  issued:        { column: 'issue_date', type: 'dateRange' },
  due:           { column: 'due_date', type: 'dateRange' },
  paid:          { column: 'paid_at', type: 'dateRange', timestamp: true },
  total:         { column: 'total', type: 'numberRange' },
}

const localToday = () => new Date().toLocaleDateString('en-CA')
const UNPAID = q => q.not('status', 'in', '("cancelled","paid","draft")')

// What each invoice list counts — shared by the list pages and the Dashboard
// tiles (see jobStatusScope). "Outstanding" is sent and not yet paid; drafts
// haven't gone to the customer so they don't count. "Overdue" is unpaid and
// either marked overdue by hand or past its due date — nothing marks it
// automatically, so the due date has to count too.
export function invoiceStatusScope(statusFilter) {
  if (statusFilter === 'outstanding') return { apply: UNPAID, orGroup: null }
  if (statusFilter === 'overdue') return { apply: UNPAID, orGroup: `status.eq.overdue,due_date.lt.${localToday()}` }
  if (statusFilter) return { apply: q => q.eq('status', statusFilter), orGroup: null }
  return { apply: q => q, orGroup: null }
}

export async function fetchInvoices(statusFilter, page = 0, search = '', filters = {}) {
  let query = supabase
    .from('invoices')
    .select(`*, customers(customer_name), jobs(job_ref, archived_at, ${JOB_ASSIGNEES_SELECT})`, { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(page * pageSize(), (page + 1) * pageSize() - 1)

  const orGroups = []
  orGroups.push(...await keywordGroups(search, INVOICE_KEYWORDS))

  const scope = invoiceStatusScope(statusFilter)
  query = scope.apply(query)
  if (scope.orGroup) orGroups.push(scope.orGroup)

  const applyFilters = await buildFilters(INVOICE_FILTERS, filters)
  query = applyFilters(query, orGroups)

  const { data, error, count } = await query
  if (error) throw error
  return { data: (data ?? []).map(inv => ({ ...inv, assignees: jobAssignees(inv.jobs) })), count, page, pageSize: pageSize() }
}

export async function createPayfastPayment(invoiceId) {
  const { data, error } = await supabase.functions.invoke('create-payfast-payment', {
    body: { invoice_id: invoiceId },
  })
  if (error) {
    // supabase-js wraps non-2xx responses in a generic "Edge Function returned
    // a non-2xx status code" message — the function's actual reason is in the
    // response body, so unwrap it for a message worth showing the user.
    const body = await error.context?.json?.().catch(() => null)
    throw new Error(body?.error || error.message)
  }
  return data
}

// PayFast's process endpoint accepts the signed fields as a query string too,
// so this is the same checkout as the POST form — just shareable as a plain link.
export function buildPayfastPaymentLink({ process_url, fields }) {
  const query = new URLSearchParams(fields).toString()
  return `${process_url}?${query}`
}

// A draft invoice is one nobody has been sent yet. The moment a payment link is
// handed to the customer it becomes outstanding — the technician's on-site flow
// does the same. Conditional on 'draft' so it can never drag a paid or overdue
// invoice back, and safe to call more than once.
export async function markInvoiceSent(invoiceId) {
  const { error } = await supabase
    .from('invoices')
    .update({ status: 'outstanding' })
    .eq('id', invoiceId)
    .eq('status', 'draft')
  if (error) throw error
}

export async function findInvoiceForJob(jobId) {
  const { data, error } = await supabase
    .from('invoices')
    .select('id, invoice_number, status')
    .eq('job_id', jobId)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data
}

export async function fetchInvoice(id) {
  const { data, error } = await supabase
    .from('invoices')
    .select('*, customers(customer_name, email, telephone, mobile), invoice_items(*), jobs(job_ref, title, payment_type, quote_id, archived_at)')
    .eq('id', id)
    .maybeSingle()

  if (error) throw error
  if (!data) throw new Error('Invoice not found.')
  data.invoice_items?.sort((a, b) => a.sort_order - b.sort_order)
  return data
}

// Computes subtotal / tax_total / total from a list of line items
export function calculateTotals(items) {
  let subtotal = 0
  let taxTotal = 0
  for (const it of items) {
    const lineSubtotal = (Number(it.quantity) || 0) * (Number(it.unit_price) || 0)
    subtotal += lineSubtotal
    taxTotal += lineSubtotal * ((Number(it.tax_rate) || 0) / 100)
  }
  return {
    subtotal: Math.round(subtotal * 100) / 100,
    tax_total: Math.round(taxTotal * 100) / 100,
    total: Math.round((subtotal + taxTotal) * 100) / 100,
  }
}

function itemRows(invoiceId, items) {
  return items.map((it, i) => ({ invoice_id: invoiceId, ...lineItemRow(it, i) }))
}

export async function createInvoice(invoice, items) {
  const invoice_ref = await nextInvoiceNumber()
  const totals = calculateTotals(items)

  const { data, error } = await supabase
    .from('invoices')
    .insert([{ ...invoice, invoice_ref, invoice_number: invoice_ref, ...totals }])
    .select()

  if (error) throw error
  const newInvoice = data[0]

  if (items.length > 0) {
    const { error: itemsError } = await supabase.from('invoice_items').insert(itemRows(newInvoice.id, items))
    if (itemsError) throw itemsError
  }

  return newInvoice
}

// `syncJob` also writes the lines to the invoice's job as its Materials, for edits
// made on the invoice side — what has been billed must show on the job too. Empty
// lists are never mirrored: clearing an invoice must not wipe the job's Materials.
export async function updateInvoice(id, updates, items, { syncJob = false } = {}) {
  const totals = items ? calculateTotals(items) : {}

  const { data, error } = await supabase
    .from('invoices')
    .update({ ...updates, ...totals })
    .eq('id', id)
    .select()

  if (error) throw error
  if (!data || data.length === 0) throw new Error('Update failed — no rows were changed. Check your permissions.')

  if (items) await replaceLineItems('invoice_items', 'invoice_id', id, items)
  if (items?.length > 0 && syncJob && data[0].job_id) {
    await replaceLineItems('job_items', 'job_id', data[0].job_id, items)
  }
}

export async function deleteInvoice(id) {
  const { error } = await supabase
    .from('invoices')
    .delete()
    .eq('id', id)

  if (error) throw error
}

// The line items a job should bill: its Materials tab, or — for jobs converted
// before job_items existed — the quote it came from.
async function jobBillableItems(job, { fallbackToQuote = true } = {}) {
  const { data: jobItems, error: jobItemsError } = await supabase
    .from('job_items')
    .select('item_id, description, quantity, unit, unit_price, tax_rate')
    .eq('job_id', job.id)
    .order('sort_order')
  if (jobItemsError) throw jobItemsError

  if (jobItems?.length > 0 || !job.quote_id || !fallbackToQuote) return jobItems || []

  const { data: quoteItems, error } = await supabase
    .from('quote_items')
    .select('item_id, description, quantity, unit, unit_price, tax_rate')
    .eq('quote_id', job.quote_id)
    .order('sort_order')
  if (error) throw error
  return quoteItems || []
}

// Puts the job's Materials onto an invoice that has no line items yet. Returns
// how many lines were added. An invoice that already has lines is left alone —
// it may have been edited by hand, or already shared with the customer.
export async function fillInvoiceFromJob(invoiceId, job) {
  const { count, error: countError } = await supabase
    .from('invoice_items')
    .select('id', { count: 'exact', head: true })
    .eq('invoice_id', invoiceId)
  if (countError) throw countError
  if (count > 0) return 0

  const items = await jobBillableItems(job)
  if (items.length > 0) await updateInvoice(invoiceId, {}, items)
  return items.length
}

// Replaces a draft invoice's lines with the job's current Materials. Only ever
// for drafts: once a payment link is out the amount is fixed, and changing the
// lines under it would leave the customer paying a different total from the one
// on the invoice.
export async function refreshDraftInvoiceFromJob(invoiceId, job) {
  const { data: invoice, error } = await supabase
    .from('invoices').select('status').eq('id', invoiceId).maybeSingle()
  if (error) throw error
  if (invoice?.status !== 'draft') throw new Error('Only a draft invoice can be refreshed from the job.')

  const items = await jobBillableItems(job)
  if (items.length === 0) throw new Error('This job has no Materials saved yet — add them on the job’s Materials tab first.')
  await updateInvoice(invoiceId, {}, items)
  return items.length
}

// Run after the job's Materials are saved: a draft invoice follows them
// automatically, so the two can't drift apart before anything is sent. An
// invoice that has already gone out is left exactly as it is — the customer has
// a payment link for that amount. Reports what happened so the page can say so.
export async function syncInvoiceToMaterials(job) {
  const invoice = await findInvoiceForJob(job.id)
  if (!invoice) return { state: 'none' }
  if (invoice.status !== 'draft') return { state: 'locked', invoice }

  // Materials only: if they were cleared on purpose, don't fall back to the quote.
  const items = await jobBillableItems(job, { fallbackToQuote: false })
  if (items.length === 0) return { state: 'empty', invoice }
  await updateInvoice(invoice.id, {}, items)
  return { state: 'synced', invoice }
}

// A charge added on the spot (the technician's "Add Charge & Generate Link")
// goes onto the job's Materials as well as the invoice, appended to whatever the
// job already has, so the Materials tab shows everything that was billed.
export async function addChargeToJobInvoice(invoiceId, job, charge) {
  const items = [...await jobBillableItems(job), charge]
  await updateInvoice(invoiceId, { status: 'outstanding' }, items, { syncJob: true })
}

// Creates an invoice from a completed job, carrying over the customer/site/title
// and the job's Materials (or, for older jobs, the quote's line items).
//
// Uses the find_or_create_draft_invoice() RPC (migration 018) instead of a plain
// find-then-insert: two technicians (or a double-tap on a slow connection)
// completing the same job at nearly the same moment used to both pass the
// "no invoice yet" check and each insert their own invoice. The RPC takes a
// Postgres advisory lock keyed on the job id, so the second caller waits and
// then gets back the first caller's row instead of creating a duplicate.
export async function createInvoiceFromJob(job) {
  const existing = await findInvoiceForJob(job.id)
  if (existing) {
    // An invoice can already exist with nothing on it — e.g. a payment link was
    // attempted before any Materials were saved — so top it up rather than
    // handing back an empty invoice.
    await fillInvoiceFromJob(existing.id, job)
    return existing
  }

  const invoice_ref = await nextInvoiceNumber()
  const issueDate = new Date().toISOString().split('T')[0]

  const { data: invoice, error: rpcError } = await supabase.rpc('find_or_create_draft_invoice', {
    p_job_id: job.id,
    p_company_id: null, // filled server-side by the company_id trigger
    p_customer_id: job.customer_id,
    p_title: job.title,
    p_invoice_ref: invoice_ref,
    p_invoice_number: invoice_ref,
    p_issue_date: issueDate,
    p_site_address: job.site_address,
    p_site_city: job.site_city,
    p_site_county: job.site_county,
    p_site_postcode: job.site_postcode,
  })
  if (rpcError) throw rpcError

  // Same pre-filled terms as the New Invoice page, only when this call made the
  // invoice. Missing terms must not stop the technician finishing the job.
  const { defaultTerms } = getSettings().documents.invoice
  if (defaultTerms && invoice.invoice_ref === invoice_ref && !invoice.terms) {
    const { error: termsError } = await supabase.from('invoices').update({ terms: defaultTerms }).eq('id', invoice.id)
    if (termsError) console.warn('Could not pre-fill the invoice terms', termsError)
    else invoice.terms = defaultTerms
  }

  // The RPC may have found an invoice rather than created one, so this only
  // fills it if it is still empty — it never duplicates existing lines.
  await fillInvoiceFromJob(invoice.id, job)

  return invoice
}

// Global payment transactions list (admin view) — every PayFast payment link
// ever generated, across all invoices, newest first.
async function invoiceIdsForCustomer(term) {
  const customerIds = await customerIdsMatching(term)
  if (!customerIds.length) return []
  const { data, error } = await supabase.from('invoices').select('id').in('customer_id', customerIds)
  if (error) throw error
  return (data ?? []).map(i => i.id)
}

// Payment links match on their own PayFast id / status, or anything about the
// invoice they belong to (ref, title, customer).
const PAYMENT_KEYWORDS = {
  columns: ['m_payment_id', 'status'],
  related: [
    { column: 'invoice_id', lookup: ['invoices', ['invoice_ref', 'title', 'payment_method']] },
    { column: 'invoice_id', resolve: invoiceIdsForCustomer },
  ],
}

const PAYMENT_FILTERS = {
  invoiceRef: { column: 'invoice_id', lookup: ['invoices', ['invoice_ref', 'title']] },
  customer:   { column: 'invoice_id', resolve: invoiceIdsForCustomer },
  paymentId:  { columns: ['m_payment_id'] },
  status:     { column: 'status', type: 'multi' },
  created:    { column: 'created_at', type: 'dateRange', timestamp: true },
  resolved:   { column: 'resolved_at', type: 'dateRange', timestamp: true },
  amount:     { column: 'amount', type: 'numberRange' },
}

export async function fetchPaymentTransactions(statusFilter, page = 0, search = '', filters = {}) {
  let query = supabase
    .from('invoice_payment_attempts')
    .select('*, invoices(invoice_ref, title, customers(customer_name))', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(page * pageSize(), (page + 1) * pageSize() - 1)

  if (statusFilter) {
    query = query.eq('status', statusFilter)
  }

  const orGroups = []
  orGroups.push(...await keywordGroups(search, PAYMENT_KEYWORDS))

  const applyFilters = await buildFilters(PAYMENT_FILTERS, filters)
  query = applyFilters(query, orGroups)

  const { data, error, count } = await query
  if (error) throw error
  return { data, count, page, pageSize: pageSize() }
}

// Audit trail for a single invoice — who generated/sent payment links, and
// what happened to each (paid / failed / refunded).
export async function fetchInvoiceEvents(invoiceId) {
  const { data, error } = await supabase
    .from('invoice_events')
    .select('*')
    .eq('invoice_id', invoiceId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data || []
}

export async function logInvoiceEvent(invoiceId, eventType, detail) {
  const profile = await getCurrentProfile().catch(() => null)
  const { error } = await supabase.from('invoice_events').insert({
    invoice_id: invoiceId,
    event_type: eventType,
    actor_id: profile?.id || null,
    actor_name: profile?.full_name || 'System',
    detail,
  })
  if (error) throw error
}

export async function sendInvoiceReceiptEmail(invoiceId, pdfBase64) {
  const { data, error } = await supabase.functions.invoke('send-invoice-receipt', {
    body: { invoice_id: invoiceId, pdf_base64: pdfBase64 },
  })
  if (error) {
    const body = await error.context?.json?.().catch(() => null)
    throw new Error(body?.error || error.message)
  }
  return data
}

export async function markInvoiceRefunded(invoiceId, reason) {
  const { error } = await supabase
    .from('invoices')
    .update({ payment_status: 'refunded', refunded_at: new Date().toISOString(), refund_reason: reason || null })
    .eq('id', invoiceId)
  if (error) throw error
  await logInvoiceEvent(invoiceId, 'refunded', reason || null)
}

export async function markInvoiceDisputed(invoiceId, reason) {
  const { error } = await supabase
    .from('invoices')
    .update({ payment_status: 'disputed' })
    .eq('id', invoiceId)
  if (error) throw error
  await logInvoiceEvent(invoiceId, 'disputed', reason || null)
}
