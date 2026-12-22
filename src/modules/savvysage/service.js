import { supabase } from '../../lib/supabase'

const run = async query => {
  const { data, error } = await query
  if (error) {
    if (error.code === '23505') throw new Error('That supplier invoice number has already been captured for this supplier.')
    if (error.code === 'PGRST202' || error.code === 'PGRST205') throw new Error('SavvySage is not switched on in the database yet.')
    throw new Error(error.message)
  }
  return data
}

// Fetches every row, 1000 at a time (the database's per-request limit).
async function all(build) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const page = await run(build().range(from, from + 999))
    rows.push(...page)
    if (page.length < 1000) return rows
  }
}

export const recordPayment = p => run(supabase.rpc('ss_record_payment', { p }))
export const allocatePayment = (id, allocations) => run(supabase.rpc('ss_allocate_payment', { p_payment: id, p_allocations: allocations }))
export const createCreditNote = p => run(supabase.rpc('ss_create_credit_note', { p }))
export const recordSupplierPayment = p => run(supabase.rpc('ss_record_supplier_payment', { p }))
export const voidEntry = (type, id, reason) => run(supabase.rpc('ss_void', { p_type: type, p_id: id, p_reason: reason }))

export const fetchOverview = () => run(supabase.rpc('ss_overview'))
export const fetchStatement = (party, id, from, to) => run(supabase.rpc('ss_statement', { p_party: party, p_id: id, p_from: from, p_to: to }))
export const fetchAged = (party, asOf, id = null) => run(supabase.rpc('ss_aged', { p_party: party, p_as_of: asOf, p_id: id }))
export const fetchVat = (from, to) => run(supabase.rpc('ss_vat_report', { p_from: from, p_to: to }))
export const fetchMoney = (from, to) => run(supabase.rpc('ss_money_report', { p_from: from, p_to: to }))

export const addBill = row => run(supabase.from('ss_bills').insert(row))
export const addExpense = row => run(supabase.from('ss_expenses').insert(row))
export const addAdjustment = row => run(supabase.from('ss_adjustments').insert(row))

const inRange = (q, { from, to }) => {
  if (from) q = q.gte('date', from)
  if (to) q = q.lte('date', to)
  return q.order('date', { ascending: false }).order('created_at', { ascending: false }).order('id')
}
export const fetchPayments = range => all(() => inRange(supabase.from('ss_payments')
  .select('*, customers(customer_name), ss_payment_allocations(amount, invoice_id, invoices(invoice_ref))'), range))
export const fetchCreditNotes = range => all(() => inRange(supabase.from('ss_credit_notes')
  .select('*, customers(customer_name), invoices(invoice_ref)'), range))
export const fetchBills = range => all(() => inRange(supabase.from('ss_bills').select('*, suppliers(name)'), range))
export const fetchBillBalances = () => all(() => supabase.from('ss_bill_balances').select('id, paid, credited, balance').order('id'))
export const fetchSupplierPayments = range => all(() => inRange(supabase.from('ss_supplier_payments')
  .select('*, suppliers(name), ss_supplier_payment_allocations(amount, ss_bills(bill_number))'), range))
export const fetchExpenses = range => all(() => inRange(supabase.from('ss_expenses').select('*'), range))

export const fetchOpenInvoices = customerId => all(() => supabase.from('ss_invoice_balances').select('*')
  .eq('customer_id', customerId).eq('counts', true).gt('balance', 0).order('issue_date').order('invoice_id'))
export const fetchOpenBills = supplierId => all(() => supabase.from('ss_bill_balances').select('*')
  .eq('supplier_id', supplierId).gt('balance', 0).order('date').order('id'))
export const fetchAdjustments = (party, id) => run(supabase.from('ss_adjustments').select('*')
  .eq(party === 'customer' ? 'customer_id' : 'supplier_id', id).is('voided_at', null).order('date'))

export async function fetchInvoiceMoney(invoiceId) {
  const [balance, allocations, credits] = await Promise.all([
    run(supabase.from('ss_invoice_balances').select('*').eq('invoice_id', invoiceId).maybeSingle()),
    run(supabase.from('ss_payment_allocations').select('amount, ss_payments(*)').eq('invoice_id', invoiceId)),
    run(supabase.from('ss_credit_notes').select('*').eq('invoice_id', invoiceId).order('date')),
  ])
  return { balance, credits, payments: allocations.filter(a => a.ss_payments).map(a => ({ ...a.ss_payments, allocated: a.amount })) }
}
export const fetchInvoiceForCredit = id => run(supabase.from('invoices').select('*, customers(*), invoice_items(*)').eq('id', id).single())
export const fetchCustomer = id => run(supabase.from('customers').select('*').eq('id', id).single())
// Any live invoice that still has something left to credit, newest first.
export const fetchCreditable = customerId => all(() => supabase.from('ss_invoice_balances').select('*')
  .eq('customer_id', customerId).eq('counts', true).order('issue_date', { ascending: false }).order('invoice_id'))
  .then(rows => rows.filter(r => r.total - r.credited > 0))
