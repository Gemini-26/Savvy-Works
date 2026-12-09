// Import of the eWorks "Active customers" list export (semicolon CSV:
// "Customer Name";Address;"Contact Name";Email;Telephone;Status) into
// the customers table.
//
//   npx supabase db query --linked "select id, customer_name, email, telephone, mobile, contact_name, address, city, postcode from customers where company_id = '<company_id>'" > existing.json
//   node scripts/eworks-import-customers.mjs <export.csv> <company_id> <existing.json> <out-dir>
//   npx supabase db query --linked -f <out-dir>/import.sql      (only after reviewing)
//
// Writes files only; it never talks to the database itself. In <out-dir>:
//   import.sql  - the import, in one transaction. Refuses to run if eWorks
//                 customers were already imported (source = 'eworks').
//   undo.sql    - removes every imported customer again (refused once a
//                 job, quote, invoice, lead or PO points at one).
//   review.csv  - every export row with what happens to it and why.
// Prints a summary to stderr.
//
// eWorks gives no customer ID, so imported rows are tagged source = 'eworks'
// and keep the eWorks name exactly (spaces tidied); later job / quote /
// invoice imports match on that name, plus email or address when the name
// is used more than once.
//
// Rules:
//   - test rows and rows with no usable name are skipped
//   - rows with the same name + address (case ignored) are merged into one
//   - a row that matches a customer already in Savvy Works (same name, and
//     same email, or one of the two has no email) is not added again: only
//     that customer's empty fields are filled in
//   - "a@x;b@x" emails: the first is the email, the rest go into notes;
//     text that is not an email ("To confirm") goes into notes
//   - our own addresses used as placeholders (@savvyplumbing.co.za etc.)
//     are moved into notes so customer emails don't come back to us
//   - phones are saved the app's way (+27-821234567); 06/07/08 numbers are
//     mobile, the rest telephone; a second number goes to the other field
//     or into notes
//   - the address keeps its lines (joined with ", "); a last line of four
//     digits becomes the postcode

import fs from 'node:fs'
import path from 'node:path'
import { normalizePhone } from '../src/shared/utils/phone.js'

const [file, companyId, existingFile, outDir] = process.argv.slice(2)
if (!file || !/^[0-9a-f-]{36}$/i.test(companyId || '') || !existingFile || !outDir) {
  console.error('Usage: node scripts/eworks-import-customers.mjs <export.csv> <company_id> <existing.json> <out-dir>')
  process.exit(1)
}

const OWN_EMAIL = /@savvy(plumbing|holdings|civils|civilsandplumbing)\.co\.za$|^savvycivilsandplumbing@gmail\.com$/i
const TEST_NAME = /^(test( \d+| job| customer)?|office test|.*\(test\))$/i
const EMAIL = /^[^@\s;,]+@[^@\s;,]+\.[a-z]{2,}$/i

// ── Read the CSV (quoted fields may hold ; and line breaks) ──
function parseCsv(text, sep = ';') {
  const rows = []
  let row = [], field = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else quoted = false
      } else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === sep) { row.push(field); field = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += ch
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  return rows.filter(r => r.some(f => f.trim()))
}

const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '')
const [header, ...rows] = parseCsv(text)
const want = ['Customer Name', 'Address', 'Contact Name', 'Email', 'Telephone', 'Status']
if (want.some((h, i) => header[i]?.trim() !== h)) {
  console.error('Unexpected columns:', header)
  process.exit(1)
}

const existingRaw = fs.readFileSync(existingFile, 'utf8')
const existing = JSON.parse(existingRaw.slice(existingRaw.indexOf('{'))).rows

// ── Helpers ─────────────────────────────────────────────────
const tidy = s => (s || '').replace(/\s+/g, ' ').trim()
const key = s => tidy(s).toLowerCase()
const junk = s => /^[\s.\-:,]*$/.test(s || '') || /^(n\/?a|none|0)$/i.test(tidy(s))
const q = v => (v == null || v === '' ? 'null' : `'${String(v).replace(/'/g, "''")}'`)

function splitAddress(raw) {
  const lines = (raw || '').split(/\r?\n/)
    .map(l => tidy(l).replace(/^[,\s]+|[,\s]+$/g, '').replace(/\s*,[\s,]*/g, ', '))
    .filter(l => l && !junk(l))
  let postcode = null
  if (lines.length > 1 && /^\d{4}$/.test(lines[lines.length - 1])) postcode = lines.pop()
  return { address: lines.join(', ') || null, postcode }
}

function splitEmails(raw) {
  const parts = tidy(raw).split(/[;,\s/]+/).filter(Boolean)
  const valid = parts.filter(p => EMAIL.test(p))
  const notEmail = valid.length ? null : (junk(raw) ? null : tidy(raw))
  return { valid, notEmail }
}

const isMobile = p => /^\+27-[678]\d{8}$/.test(p)
function splitPhones(raw) {
  let value = tidy(raw).replace(/^\+27-\s*(?=\+)/, '') // "+27-+971 52…"
  if (!value.replace(/\D/g, '')) return []
  // Two numbers in one field: split on / or on a space between two runs of 9+ digits.
  const parts = value.split(/\s*[/;,]\s*|\s+(?=0\d{8,})/).filter(p => p.replace(/\D/g, '').length >= 4)
  const out = []
  for (const p of parts) {
    const digits = p.replace(/\D/g, '')
    if (digits.length < 9 && out.length) continue // "/0176" extension-style tails stay with the first
    // "+27-27646581557": the country code typed twice.
    const n = normalizePhone(p).replace(/^\+27-27(\d{9})$/, '+27-$1')
    if (!n) continue
    if (/^\+27-/.test(n) && n.length !== 13) summary.oddPhones++ // a digit short or extra in eWorks: kept as typed
    out.push(n)
  }
  return out
}

// ── Build customers ─────────────────────────────────────────
const review = [['Row', 'Customer Name', 'Action', 'Reason', 'Saved as']]
const summary = { rows: rows.length, added: 0, merged: 0, matchedExisting: 0, skipped: 0, ownEmailMoved: 0, extraEmails: 0, notEmail: 0, twoPhones: 0, noEmail: 0, noPhone: 0, oddPhones: 0, postcodes: 0 }
const byNameAddr = new Map()
const add = []
const fillExisting = new Map()
const existingByName = new Map()
for (const e of existing) {
  const k = key(e.customer_name)
  if (!existingByName.has(k)) existingByName.set(k, [])
  existingByName.get(k).push(e)
}
const usedExisting = new Set()

rows.forEach((r, i) => {
  const rowNo = i + 2 // header is line 1
  let [rawName, rawAddr, rawContact, rawEmail, rawPhone] = r
  let name = tidy(rawName).replace(/^:\s*/, '')
  const contact = junk(rawContact) ? null : tidy(rawContact).replace(/^:\s*/, '')
  if (junk(name)) name = contact || ''
  if (!name) { summary.skipped++; review.push([rowNo, tidy(rawName), 'Skipped', 'No customer name', '']); return }
  if (TEST_NAME.test(name)) { summary.skipped++; review.push([rowNo, name, 'Skipped', 'Test entry', '']); return }

  const notes = []
  const { address, postcode } = splitAddress(rawAddr)
  if (postcode) summary.postcodes++

  let { valid: emails, notEmail } = splitEmails(rawEmail)
  if (notEmail) { notes.push(`eWorks email field: ${notEmail}`); summary.notEmail++ }
  const own = emails.filter(e => OWN_EMAIL.test(e))
  if (own.length) { notes.push(`eWorks email (ours): ${own.join(', ')}`); summary.ownEmailMoved++ }
  emails = emails.filter(e => !OWN_EMAIL.test(e))
  if (emails.length > 1) { notes.push(`Other emails: ${emails.slice(1).join(', ')}`); summary.extraEmails++ }
  const email = emails[0]?.toLowerCase() || null
  if (!email) summary.noEmail++

  const phones = splitPhones(rawPhone)
  if (phones.length > 1) summary.twoPhones++
  if (!phones.length) summary.noPhone++
  let mobile = null, telephone = null
  for (const p of phones) {
    if (isMobile(p) && !mobile) mobile = p
    else if (!telephone) telephone = p
    else if (!mobile) mobile = p
    else notes.push(`Other number: ${p}`)
  }

  const c = { row: rowNo, customer_name: name, contact_name: contact, email, mobile, telephone, address, postcode, notes }

  // Same name + address twice in the export: one customer.
  const na = `${key(name)}|${key(address)}`
  const first = byNameAddr.get(na)
  if (first) {
    for (const f of ['contact_name', 'email', 'mobile', 'telephone', 'postcode']) {
      if (!first[f] && c[f]) first[f] = c[f]
      else if (c[f] && first[f] !== c[f] && f !== 'postcode') first.notes.push(`Also in eWorks: ${c[f]}`)
    }
    first.notes.push(...notes.filter(n => !first.notes.includes(n)))
    summary.merged++
    review.push([rowNo, name, 'Merged', `Same name and address as row ${first.row}`, ''])
    return
  }
  byNameAddr.set(na, c)

  // Already in Savvy Works?
  const candidates = (existingByName.get(key(name)) || []).filter(e => !usedExisting.has(e.id))
  const match = candidates.find(e => email && key(e.email) === email)
    || candidates.find(e => !e.email || !email)
  if (match) {
    usedExisting.add(match.id)
    const fill = {}
    if (!match.contact_name && contact) fill.contact_name = contact
    if (!match.email && email) fill.email = email
    if (!match.mobile && mobile) fill.mobile = mobile
    if (!match.telephone && telephone) fill.telephone = telephone
    if (!match.address && address) fill.address = address
    if (!match.postcode && postcode) fill.postcode = postcode
    fillExisting.set(match.id, fill)
    c.existing = match.id
    summary.matchedExisting++
    review.push([rowNo, name, 'Already in Savvy Works', Object.keys(fill).length ? `Empty fields filled: ${Object.keys(fill).join(', ')}` : 'Nothing to fill in', match.id])
    return
  }

  add.push(c)
})

for (const c of add) {
  summary.added++
  review.push([c.row, c.customer_name, 'Added', c.notes.join(' | '), [c.email, c.mobile || c.telephone, c.address].filter(Boolean).join(' · ')])
}
review.sort((a, b) => (a[0] === 'Row' ? -1 : b[0] === 'Row' ? 1 : a[0] - b[0]))

// ── SQL ─────────────────────────────────────────────────────
const sql = []
sql.push('-- Generated by scripts/eworks-import-customers.mjs')
sql.push('begin;')
sql.push(`do $$ begin
  if exists (select 1 from customers where company_id = ${q(companyId)} and source = 'eworks') then
    raise exception 'eWorks customers were already imported: import skipped.';
  end if;
end $$;`)
const COLS = 'company_id, customer_name, contact_name, email, mobile, telephone, address, postcode, country, notes, status, source'
for (let i = 0; i < add.length; i += 500) {
  const chunk = add.slice(i, i + 500).map(c =>
    `(${q(companyId)}, ${q(c.customer_name)}, ${q(c.contact_name)}, ${q(c.email)}, ${q(c.mobile)}, ${q(c.telephone)}, ${q(c.address)}, ${q(c.postcode)}, 'South Africa', ${q(c.notes.join('\n') || null)}, 'active', 'eworks')`)
  sql.push(`insert into customers (${COLS}) values\n${chunk.join(',\n')};`)
}
for (const [id, fill] of fillExisting) {
  const sets = Object.entries(fill).map(([k, v]) => `${k} = coalesce(nullif(${k}, ''), ${q(v)})`)
  if (sets.length) sql.push(`update customers set ${sets.join(', ')} where id = ${q(id)} and company_id = ${q(companyId)};`)
}
sql.push('commit;')
sql.push(`select count(*) filter (where source = 'eworks') as imported, count(*) as all_customers from customers where company_id = ${q(companyId)};`)

const undo = `-- Removes the eWorks customer import (scripts/eworks-import-customers.mjs).
-- Filled-in fields on customers that were already in Savvy Works stay.
begin;
do $$ begin
  if exists (select 1 from customers c where c.company_id = ${q(companyId)} and c.source = 'eworks' and (
       exists (select 1 from jobs where customer_id = c.id)
    or exists (select 1 from quotes where customer_id = c.id)
    or exists (select 1 from invoices where customer_id = c.id)
    or exists (select 1 from leads where customer_id = c.id)
    or exists (select 1 from purchase_orders where customer_id = c.id))) then
    raise exception 'Some imported customers are already used by jobs, quotes, invoices, leads or POs: undo refused.';
  end if;
end $$;
delete from customers where company_id = ${q(companyId)} and source = 'eworks';
commit;
`

const csvCell = v => `"${String(v ?? '').replace(/"/g, '""')}"`
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'import.sql'), sql.join('\n') + '\n')
fs.writeFileSync(path.join(outDir, 'undo.sql'), undo)
fs.writeFileSync(path.join(outDir, 'review.csv'), '﻿' + review.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n')
console.error(JSON.stringify(summary, null, 2))
