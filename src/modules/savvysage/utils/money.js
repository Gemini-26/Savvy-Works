// Money arithmetic in whole cents, so totals never drift by a cent.
export const cents = v => Math.round((Number(v) || 0) * 100)
export const fromCents = c => c / 100
export const sum = (rows, field) => fromCents(rows.reduce((t, r) => t + cents(typeof field === 'function' ? field(r) : r[field]), 0))

// VAT already inside a total: R115 at 15% -> R15.
export const vatInside = (total, rate) => fromCents(Math.round(cents(total) * rate / (100 + Number(rate))))

export function lineTotals(lines) {
  let net = 0, vat = 0
  for (const l of lines) {
    const n = (Number(l.quantity) || 0) * (Number(l.unit_price) || 0)
    net += n
    vat += n * (Number(l.tax_rate) || 0) / 100
  }
  const subtotal = fromCents(cents(net)), tax = fromCents(cents(vat))
  return { subtotal, tax_total: tax, total: fromCents(cents(subtotal) + cents(tax)) }
}

// Pays the oldest invoices first. rows: [{ id, balance }] already oldest-first.
export function spreadOldestFirst(amount, rows) {
  let left = cents(amount)
  const out = {}
  for (const r of rows) {
    const take = Math.min(left, Math.max(cents(r.balance), 0))
    if (take > 0) out[r.id] = fromCents(take)
    left -= take
  }
  return out
}

// Excel/Sage-friendly CSV. Text starting with = + - @ is escaped so a
// spreadsheet never runs it as a formula; real numbers are left alone.
export function toCsv(columns, rows) {
  const cell = v => {
    if (v === null || v === undefined) return ''
    if (typeof v === 'number') return String(v)
    let s = String(v)
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [columns.map(c => cell(c.label)).join(','), ...rows.map(r => columns.map(c => cell(c.get(r))).join(','))].join('\r\n')
}

export function downloadCsv(filename, columns, rows) {
  const url = URL.createObjectURL(new Blob(['\ufeff' + toCsv(columns, rows)], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
