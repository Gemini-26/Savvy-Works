// Import of the eWorks supplier list export (semicolon CSV:
// "Supplier Name";Address;"Contact Name";Email;Telephone;Status) into the
// suppliers table — the same table the Purchase Order "Supplier" picker and
// Contacts › Suppliers lists read.
//
//   npx supabase db query --linked "select id, name, contact_name, email, phone, mobile, address, city, county, postcode from suppliers where company_id = '<company_id>'" > existing.json
//   node scripts/eworks-import-suppliers.mjs <export.csv> <company_id> <existing.json> <out-dir>
//   npx supabase db query --linked -f <out-dir>/import.sql      (only after reviewing)
//
// Writes files only; it never talks to the database itself. In <out-dir>:
//   import.sql  - the import, in one transaction (refuses to run twice)
//   undo.sql    - removes the imported suppliers again by id (refused once a
//                 purchase order points at one)
//   review.csv  - every export row with what happens to it and why
//
// suppliers has no notes or source column, so imported rows get ids made
// here (listed in undo.sql) and keep the eWorks name exactly (spaces tidied)
// so a later eWorks PO import can match on it.
//
// Rules:
//   - a supplier already in Savvy Works with the same name only gets its
//     empty fields filled in
//   - same name twice in the export: one supplier
//   - several emails are kept comma-separated (every one gets PO emails);
//     our own @savvyplumbing addresses are dropped
//   - contact names that are really the supplier's name, a place, a code,
//     a phone number or an email are moved to the right field or dropped
//   - phones are saved the app's way (+27-821234567); 06/07/08 = mobile
//   - address lines: four-digit last line = postcode, a province = county,
//     the next last line = city, the rest = address

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { normalizePhone } from '../src/shared/utils/phone.js'

const [file, companyId, existingFile, outDir] = process.argv.slice(2)
if (!file || !/^[0-9a-f-]{36}$/i.test(companyId || '') || !existingFile || !outDir) {
  console.error('Usage: node scripts/eworks-import-suppliers.mjs <export.csv> <company_id> <existing.json> <out-dir>')
  process.exit(1)
}

const OWN_EMAIL = /@savvy(plumbing|holdings|civils|civilsandplumbing)\.co\.za$|^savvycivilsandplumbing@gmail\.com$/i
const EMAIL = /^[^@\s;,]+@[^@\s;,]+\.[a-z]{2,}$/i
// Contacts that look like a short form of the supplier's name but are a person.
const PERSON_CONTACTS = new Set(['louis'])
const PROVINCES = /^(gauteng|limpopo|mpumalanga|north west|free state|kwazulu[- ]natal|kzn|western cape|eastern cape|northern cape)$/i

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
const want = ['Supplier Name', 'Address', 'Contact Name', 'Email', 'Telephone', 'Status']
if (want.some((h, i) => header[i]?.trim() !== h)) {
  console.error('Unexpected columns:', header)
  process.exit(1)
}

const existingRaw = fs.readFileSync(existingFile, 'utf8')
const existing = JSON.parse(existingRaw.slice(existingRaw.indexOf('{'))).rows

const tidy = s => (s || '').replace(/\s+/g, ' ').trim()
const key = s => tidy(s).toLowerCase()
const junk = s => /^[\s.\-:,]*$/.test(s || '') || /^(n\/?a|none|0|default)$/i.test(tidy(s))
const q = v => (v == null || v === '' ? 'null' : `'${String(v).replace(/'/g, "''")}'`)

function splitAddress(raw) {
  let lines = (raw || '').split(/\r?\n/)
    .map(l => tidy(l).replace(/^[,\s]+|[,\s]+$/g, '').replace(/\s*,[\s,]*/g, ', '))
    .filter(l => l && !junk(l) && !/^reg\.? ?no\b/i.test(l))
  // "BENONI / BENONI": the same line twice in a row.
  lines = lines.filter((l, i) => i === 0 || key(l) !== key(lines[i - 1]))
  let postcode = null, county = null, city = null
  if (lines.length && /^\d{4}$/.test(lines.at(-1))) postcode = lines.pop()
  if (lines.length > 1 && PROVINCES.test(lines.at(-1))) county = lines.pop()
  if (lines.length && !/\d/.test(lines.at(-1)) && (lines.length > 1 || !/,/.test(lines[0]))) city = lines.pop()
  let address = lines.join(', ').replace(/,\s*south africa$/i, '')
  // "…, Johannesburg South, 2190": a postcode typed at the end of the street line.
  const tail = address.match(/,\s*(\d{4})$/)
  if (tail && (!postcode || postcode === tail[1])) { postcode = tail[1]; address = address.slice(0, tail.index) }
  return { address: address || null, city, county, postcode }
}

function phones(raw) {
  let value = tidy(raw).replace(/[()]/g, '')
  if (!value.replace(/\D/g, '')) return []
  value = value.replace(/\/\d{1,2}$/, '') // "4502606/7": the second line's last digit
  return value.split(/\s*[/;,]\s*/).map(p => normalizePhone(p)).filter(Boolean)
}
const isMobile = p => /^\+27-([67]|8[1-4])\d{8}$/.test(p) // 086/087 are office lines

const review = [['Row', 'Supplier Name', 'Action', 'Changes', 'Saved as']]
const summary = { rows: rows.length, added: 0, merged: 0, matchedExisting: 0, ownEmailDropped: 0, noEmail: 0, noPhone: 0 }
const byName = new Map()
const existingByName = new Map(existing.map(e => [key(e.name), e]))
const add = []
const fills = []

rows.forEach((r, i) => {
  const rowNo = i + 2
  const [rawName, rawAddr, rawContact, rawEmail, rawPhone] = r
  const name = tidy(rawName)
  const notes = []
  if (!name) { review.push([rowNo, '', 'Skipped', 'No supplier name', '']); return }

  const addr = splitAddress(rawAddr)

  let emailList = tidy(rawEmail).split(/[;,\s]+/).filter(e => EMAIL.test(e)).map(e => e.toLowerCase())
  const own = emailList.filter(e => OWN_EMAIL.test(e))
  if (own.length) { notes.push(`Dropped our own email ${own.join(', ')}`); summary.ownEmailDropped++ }
  emailList = emailList.filter(e => !OWN_EMAIL.test(e))

  let phoneList = phones(rawPhone)

  let contact = tidy(rawContact)
  const placeWords = [addr.address, addr.city].filter(Boolean).map(key)
  if (EMAIL.test(contact)) {
    if (!emailList.includes(contact.toLowerCase())) emailList.push(contact.toLowerCase())
    notes.push('Contact was an email: moved to email'); contact = ''
  } else if (/^[\d\s()+-]{9,}$/.test(contact)) {
    const p = normalizePhone(contact)
    if (p && !phoneList.includes(p)) phoneList.push(p)
    notes.push('Contact was a phone number: moved to phone'); contact = ''
  } else if (contact && !PERSON_CONTACTS.has(key(contact)) && (key(name).startsWith(key(contact)) || key(contact) === key(name)
      || placeWords.some(w => w === key(contact) || w.split(', ').includes(key(contact)))
      || /^[A-Z]{3}\d{3}$/.test(contact))) {
    notes.push(`Contact "${contact}" was not a person: left blank`); contact = ''
  }
  if (junk(contact)) contact = ''

  let phone = null, mobile = null
  for (const p of phoneList) {
    if (isMobile(p) && !mobile) mobile = p
    else if (!phone) phone = p
    else if (!mobile) mobile = p
  }
  const email = emailList.join(', ') || null
  if (!email) summary.noEmail++
  if (!phone && !mobile) summary.noPhone++

  const s = { row: rowNo, id: crypto.randomUUID(), name, contact_name: contact || null, email, phone, mobile, ...addr, notes }

  const dup = byName.get(key(name))
  if (dup) {
    for (const f of ['contact_name', 'email', 'phone', 'mobile', 'address', 'city', 'county', 'postcode']) if (!dup[f] && s[f]) dup[f] = s[f]
    summary.merged++
    review.push([rowNo, name, 'Merged', `Same name as row ${dup.row}`, ''])
    return
  }
  byName.set(key(name), s)

  const match = existingByName.get(key(name))
  if (match) {
    const fill = {}
    for (const f of ['contact_name', 'email', 'phone', 'mobile', 'address', 'city', 'county', 'postcode']) if (!match[f] && s[f]) fill[f] = s[f]
    fills.push([match.id, fill])
    summary.matchedExisting++
    review.push([rowNo, name, 'Already in Savvy Works', Object.keys(fill).length ? `Empty fields filled: ${Object.keys(fill).join(', ')}` : 'Nothing to fill in', match.id])
    return
  }
  add.push(s)
})

for (const s of add) {
  summary.added++
  review.push([s.row, s.name, 'Added', s.notes.join(' | '),
    [s.contact_name, s.email, s.phone, s.mobile, s.address, s.city, s.county, s.postcode].filter(Boolean).join(' · ')])
}
review.sort((a, b) => (a[0] === 'Row' ? -1 : b[0] === 'Row' ? 1 : a[0] - b[0]))

const ids = add.map(s => q(s.id)).join(', ')
const sql = ['-- Generated by scripts/eworks-import-suppliers.mjs', 'begin;']
if (add.length) {
  sql.push(`do $$ begin
  if exists (select 1 from suppliers where id in (${ids})) then
    raise exception 'These suppliers were already imported: import skipped.';
  end if;
end $$;`)
  sql.push(`insert into suppliers (id, company_id, name, contact_name, email, phone, mobile, address, city, county, postcode, active) values\n` +
    add.map(s => `(${q(s.id)}, ${q(companyId)}, ${q(s.name)}, ${q(s.contact_name)}, ${q(s.email)}, ${q(s.phone)}, ${q(s.mobile)}, ${q(s.address)}, ${q(s.city)}, ${q(s.county)}, ${q(s.postcode)}, true)`).join(',\n') + ';')
}
for (const [id, fill] of fills) {
  const sets = Object.entries(fill).map(([k, v]) => `${k} = coalesce(nullif(${k}, ''), ${q(v)})`)
  if (sets.length) sql.push(`update suppliers set ${sets.join(', ')} where id = ${q(id)} and company_id = ${q(companyId)};`)
}
sql.push('commit;')
sql.push(`select count(*) as all_suppliers, count(*) filter (where active) as active from suppliers where company_id = ${q(companyId)};`)

const undo = `-- Removes the eWorks supplier import (scripts/eworks-import-suppliers.mjs).
-- Filled-in fields on suppliers that were already in Savvy Works stay.
begin;
do $$ begin
  if exists (select 1 from purchase_orders where supplier_id in (${ids || 'null'})) then
    raise exception 'Some imported suppliers are already used on purchase orders: undo refused.';
  end if;
end $$;
delete from suppliers where id in (${ids || 'null'});
commit;
`

const csvCell = v => `"${String(v ?? '').replace(/"/g, '""')}"`
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'import.sql'), sql.join('\n') + '\n')
fs.writeFileSync(path.join(outDir, 'undo.sql'), undo)
fs.writeFileSync(path.join(outDir, 'review.csv'), '﻿' + review.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n')
console.error(JSON.stringify(summary, null, 2))
