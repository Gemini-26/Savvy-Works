// Import of the Savvy Holdings trailer spreadsheet
// ("SAVVY FLEET QUALITY CHECKLIST AND REGISTER 2025.xlsx") into the
// holdings_* tables (migration 20261207100000_holdings_fleet.sql).
//
//   node scripts/holdings-import-fleet.mjs <file.xlsx> <company_id> [--replace] > import.sql
//   npx supabase db query --linked -f import.sql
//
// Writes SQL only; it never talks to the database itself. Without --replace
// the SQL refuses to run if the company already has trailers, so it can't
// import twice. With --replace it first DELETES the company's trailers,
// their checks and move history, and its trailer clients, then imports the
// sheet as the new starting point (refused once checks or moves have been
// recorded in the app, so real work is never wiped by accident).
//
// What it does:
//   - "CLIENT INSURANCE" sheet -> holdings_clients (name, insured)
//   - "SHEET" register         -> holdings_trailers, one per row with a name
//   - each row's checklist     -> one imported holdings_trailer_inspections
//                                 row (the sheet only kept the latest check)
//   - each trailer is linked to a client with the app's own rule
//     (clientForLabel in src/modules/holdings/fleet.js: the name without its
//     number; after a "/" or "\" the last part). Names no client fits become
//     new clients (insured = No). A few judgement calls are in CLIENT_FIXES.
// Prints a summary to stderr.

import fs from 'node:fs'
import { unzipSync, strFromU8 } from 'fflate'
import { clientForLabel, clientNameFromLabel } from '../src/modules/holdings/fleet.js'

const args = process.argv.slice(2)
const replace = args.includes('--replace')
const [file, companyId] = args.filter(a => !a.startsWith('--'))
if (!file || !/^[0-9a-f-]{36}$/i.test(companyId || '')) {
  console.error('Usage: node scripts/holdings-import-fleet.mjs <file.xlsx> <company_id> [--replace]')
  process.exit(1)
}

// Client judgement calls, keyed by the client part of the trailer name
// (clientNameFromLabel). Typos and names that fit more than one client.
const CLIENT_FIXES = {
  'WOODLANDS': 'CENTRAL DEV MAIN - WOODLANDS',   // decided 2026-12-07
  'SUPERSPAR': 'SUPERSPAR BEL AIR',              // the one on Malibongwe & Bellairs
  'BED CENTRE': 'THE BED CENTRE',
  'SPUR HAWH LAKE': 'SPUR HAWK LAKE',
  'MATTERESS OUTLET': 'MATTRESS OUTLET',
  'SPECSAVER': 'SPECSAVERS',
}
// Names on the sheet that are not a client: the trailer is standing empty.
const VACANT_NAMES = new Set(['VACANT', 'OFF RD'])
// Names kept on the trailer but not made into a client (STOLLEN = stolen?).
const NO_CLIENT = new Set(['STOLLEN'])

// ── Read the workbook ───────────────────────────────────────
const zip = unzipSync(new Uint8Array(fs.readFileSync(file)))
const xml = name => strFromU8(zip[name])
const decode = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

const shared = (xml('xl/sharedStrings.xml').match(/<si>[\s\S]*?<\/si>/g) || [])
  .map(si => decode((si.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('')))

const workbook = xml('xl/workbook.xml')
const rels = xml('xl/_rels/workbook.xml.rels')
function sheetRows(sheetName) {
  const rid = workbook.match(new RegExp(`<sheet [^>]*name="${sheetName}"[^>]*r:id="([^"]+)"`))?.[1]
  const target = rels.match(new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`))?.[1]
  if (!target) throw new Error(`Sheet not found: ${sheetName}`)
  const sheet = xml(`xl/${target.replace(/^\/?xl\//, '')}`)
  const rows = []
  for (const row of sheet.match(/<row [\s\S]*?<\/row>/g) || []) {
    const r = Number(row.match(/ r="(\d+)"/)[1])
    const cells = {}
    for (const c of row.match(/<c [^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []) {
      const col = c.match(/r="([A-Z]+)\d+"/)[1]
      const type = c.match(/ t="([^"]+)"/)?.[1]
      let v = c.match(/<v>([\s\S]*?)<\/v>/)?.[1]
      if (type === 's' && v != null) v = shared[Number(v)]
      else if (type === 'inlineStr') v = decode(c.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] || '')
      else if (v != null) v = decode(v)
      if (v != null && String(v).trim() !== '') cells[col] = String(v).replace(/\s+/g, ' ').trim()
    }
    rows.push({ r, cells })
  }
  return rows
}

// ── Helpers ─────────────────────────────────────────────────
const q = v => (v == null || v === '' ? 'null' : `'${String(v).replace(/'/g, "''")}'`)
const norm = s => (s || '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

const PRESENT = { K: 'plate', L: 'disk', M: 'weights', N: 'hook', O: 'arrow_frame', P: 'tyres', Q: 'axle', R: 'tracker' }
const CONDITION = { T: 'frame', U: 'plate', V: 'disk', W: 'weights', X: 'hook', Y: 'arrow_frame', Z: 'tyres', AA: 'rims', AB: 'axle', AC: 'paint' }

function yesNo(v) {
  const s = (v || '').toLowerCase()
  return s === 'yes' ? true : s === 'no' ? false : undefined
}
function rating(v) {
  const s = (v || '').toLowerCase().replace(/[^a-z]/g, '')
  return { good: 'good', fair: 'fair', poor: 'poor', na: 'na' }[s]
}
// Sheet dates are typed by hand: 20/09/2026, 12-/08/2026, 27/092026.
function parseDate(raw) {
  if (!raw) return null
  if (/^\d{5}$/.test(raw)) { // an Excel serial date
    const d = new Date(Date.UTC(1899, 11, 30) + Number(raw) * 86400000)
    return d.toISOString().slice(0, 10)
  }
  const digits = raw.replace(/[^0-9/]/g, '')
  let m = digits.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/) || digits.match(/^(\d{1,2})\/(\d{2})(\d{4})$/)
  if (!m) return null
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

// ── Clients ─────────────────────────────────────────────────
const clients = sheetRows('CLIENT INSURANCE')
  .filter(({ cells }) => cells.A && cells.A !== 'CLIENT')
  .map(({ cells }) => ({ name: cells.A, insured: (cells.C || '').toUpperCase() === 'YES' }))

const clientList = clients.map(c => ({ name: c.name, is_active: true }))
const newClients = []
const unsure = []
// The client name for a trailer name, adding a new client when none fits.
function linkClient(label) {
  const want = clientNameFromLabel(label)
  if (!want || NO_CLIENT.has(want)) return null
  // A judgement call names its client outright.
  if (CLIENT_FIXES[want]) return addClient(CLIENT_FIXES[want])
  const found = clientForLabel(want, clientList)
  if (found.kind === 'existing') return found.client.name
  if (found.kind === 'unsure') unsure.push(`${label} -> ${want} (could be ${found.options.map(o => o.name).join(' / ')})`)
  // No client yet, or more than one could fit: the name is its own client.
  return addClient(found.name || want)
}
function addClient(name) {
  if (!clientList.some(c => c.name === name)) {
    clientList.push({ name, is_active: true })
    newClients.push(name)
  }
  return name
}

// ── Trailers ────────────────────────────────────────────────
const out = []
const summary = { clients: clients.length, trailers: 0, linked: 0, vacant: 0, impound: 0, inspections: 0, badDates: [], newClients, unsure }
const today = new Date().toISOString().slice(0, 10)

out.push('-- Generated by scripts/holdings-import-fleet.mjs')
out.push('begin;')
if (replace) {
  out.push(`do $$ begin
  if exists (select 1 from holdings_trailer_inspections where company_id = ${q(companyId)} and not imported)
  or exists (select 1 from holdings_trailer_events where company_id = ${q(companyId)} and done_by is not null) then
    raise exception 'Checks or moves were recorded in the app: replace refused.';
  end if;
end $$;`)
  out.push(`delete from holdings_trailers where company_id = ${q(companyId)};`) // checks + history cascade
  out.push(`delete from holdings_clients where company_id = ${q(companyId)};`)
} else {
  out.push(`do $$ begin
  if exists (select 1 from holdings_trailers where company_id = ${q(companyId)}) then
    raise exception 'This company already has trailers: import skipped.';
  end if;
end $$;`)
}

for (const c of clients) {
  out.push(`insert into holdings_clients (company_id, name, insured) values (${q(companyId)}, ${q(c.name)}, ${c.insured});`)
}
const clientInsertAt = out.length

for (const { r, cells } of sheetRows('SHEET')) {
  if (!cells.B || norm(cells.B) === 'TRAILER CLIENT') continue // header row
  summary.trailers++
  const rawLabel = cells.B
  const vacant = VACANT_NAMES.has(norm(rawLabel))
  const impound = /IMPOUND/i.test(cells.C || '')
  const status = vacant ? 'vacant' : impound ? 'impound' : 'deployed'
  if (vacant) summary.vacant++
  if (impound) summary.impound++
  const label = vacant ? null : rawLabel
  const clientName = label ? linkClient(label) : null
  if (clientName) summary.linked++

  const clientSql = clientName
    ? `(select id from holdings_clients where company_id = ${q(companyId)} and name = ${q(clientName)} limit 1)`
    : 'null'

  out.push(`with t as (
  insert into holdings_trailers (company_id, serial_no, tracker_serial, tracker_ref, license_reg, label, client_id, status, location, trailer_type, trailer_size, sheet_row)
  values (${q(companyId)}, ${q(cells.E)}, ${q(cells.F)}, ${q(cells.G)}, ${q(cells.D)}, ${q(label)}, ${clientSql}, ${q(status)}, ${q(cells.C)}, ${q(cells.I)}, ${q(cells.J)}, ${r})
  returning id
)`)

  const present = {}
  for (const [col, key] of Object.entries(PRESENT)) { const v = yesNo(cells[col]); if (v !== undefined) present[key] = v }
  const condition = {}
  for (const [col, key] of Object.entries(CONDITION)) { const v = rating(cells[col]); if (v) condition[key] = v }
  const hasCheck = Object.keys(present).length || Object.keys(condition).length || cells.AD || cells.AE

  if (hasCheck) {
    summary.inspections++
    let date = parseDate(cells.AE)
    let comment = cells.AF || null
    if (cells.AE && !date) {
      summary.badDates.push(`${rawLabel}: "${cells.AE}"`)
      comment = [comment, `(Date in spreadsheet: ${cells.AE})`].filter(Boolean).join(' ')
    } else if (date && date > today) {
      summary.badDates.push(`${rawLabel}: "${cells.AE}" (in the future, left blank)`)
      date = null
      comment = [comment, `(Date in spreadsheet: ${cells.AE})`].filter(Boolean).join(' ')
    } else if (date && date < '2025-01-01') {
      summary.badDates.push(`${rawLabel}: "${cells.AE}" (kept as ${date})`)
    }
    out.push(`insert into holdings_trailer_inspections (company_id, trailer_id, inspected_on, present, condition, comment, label_at_check, location_at_check, inspector_name, imported)
select ${q(companyId)}, t.id, ${q(date)}, ${q(JSON.stringify(present))}::jsonb, ${q(JSON.stringify(condition))}::jsonb, ${q(comment)}, ${q(label)}, ${q(cells.C)}, ${q(cells.AD)}, true from t;`)
  } else {
    out.push('select 1 from t;')
  }
}

// Clients that only exist because a trailer carries their name.
out.splice(clientInsertAt, 0, ...newClients.map(name =>
  `insert into holdings_clients (company_id, name, insured, notes) values (${q(companyId)}, ${q(name)}, false, 'Added from the trailer names');`))

out.push('commit;')
out.push(`select (select count(*) from holdings_clients where company_id = ${q(companyId)}) as clients,
       (select count(*) from holdings_trailers where company_id = ${q(companyId)}) as trailers,
       (select count(*) from holdings_trailers where company_id = ${q(companyId)} and client_id is not null) as linked,
       (select count(*) from holdings_trailer_inspections where company_id = ${q(companyId)}) as inspections;`)

console.log(out.join('\n'))
console.error(JSON.stringify(summary, null, 2))
