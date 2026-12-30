// The full shape of the company-wide settings, with defaults that reproduce
// exactly how the app behaved before General Settings existed. The database row
// (company_settings.settings) only holds what an admin has saved; everything is
// read through mergeSettings() so a missing key always means "the default".
//
// Adding a setting: add it here with today's behaviour as the default, add a
// field in settingsSections.js, then read it with getSettings() / useSettings().

import { DOCUMENT_DEFAULTS, DEFAULT_BANKING } from './documentDefaults'

export const ROLES = ['admin', 'viewer', 'technician']
export const OFFICE_ROLES = ['admin', 'viewer']   // roles that use the office menu
export const ROLE_LABELS = { admin: 'Admins', viewer: 'Viewers', technician: 'Technicians' }

export const QUOTE_STATUS_OPTIONS = [
  ['draft', 'Draft'], ['sent', 'Sent'], ['actioned', 'Actioned'],
  ['accepted', 'Accepted'], ['rejected', 'Rejected'], ['converted', 'Converted'],
]
export const JOB_STATUS_OPTIONS = [
  ['new', 'New'], ['assigned', 'Assigned'], ['scheduled', 'Scheduled'], ['in_progress', 'In Progress'],
  ['on_hold', 'On Hold'], ['pending_confirmation', 'Pending Confirmation'], ['completed', 'Completed'],
  ['invoiced', 'Invoiced'], ['cancelled', 'Cancelled'],
]
export const INVOICE_STATUS_OPTIONS = [
  ['draft', 'Draft'], ['sent', 'Sent'], ['outstanding', 'Outstanding'],
  ['overdue', 'Overdue'], ['paid', 'Paid'], ['cancelled', 'Cancelled'],
]

export const DEFAULT_SETTINGS = {
  // Letterhead on every quote, invoice, PO and signed-policy PDF.
  company: {
    name: 'Savvy Civils & Plumbing',
    address: '13 Bartlett Road,\nBeyers Park,\nBoksburg\nJohannesburg\nSouth Africa\n1459',
    tel: '+27-11 894 3942/087 806 6262',
    fax: '',
    email: 'sales@savvyplumbing.co.za',
    web: 'sales@savvyplumbing.co.za',
    regNo: '2018/397154/07',
    vatNo: '4050292590',
    // Printed under the T&Cs on documents that show banking details.
    banking: DEFAULT_BANKING,
  },

  // Layout, wording and T&Cs of the quote / invoice / purchase order PDFs.
  documents: DOCUMENT_DEFAULTS,

  // WhatsApp messages. {placeholders} are filled in when the message is sent;
  // a part in [square brackets] is left out when its placeholder is empty.
  messages: {
    quoteWhatsapp: 'Hi {customer}, here is your quote {ref}[ for {title}] — total {total}[, valid until {valid_until}]. Reply here to accept it and we’ll book the work in.',
    invoiceWhatsapp: 'Hi {customer}, here is your invoice {ref}[ for {title}] — total {total}. You can pay securely online here: {link}',
    receiptWhatsapp: 'Hi {customer}, thank you for your payment of {total} for {title_or_ref}. Your invoice is marked as paid — let us know if you’d like a copy of the receipt.',
  },

  pricing: {
    vatRate: 15,
  },

  // Choices offered in drop-downs. Records keep whatever value they were saved
  // with, even if it is later removed from a list.
  dropdowns: {
    jobTypes: ['New Job', 'Maintenance', 'Emergency', 'Inspection', 'Installation', 'Repair', 'Comeback Job', '30-Day Account', '60-Day Account', 'Other'],
    paymentTypes: ['Cash', 'Card', 'EFT', 'Payment Link', 'Account (30-Day)', 'Account (60-Day)', 'Insurance Claim'],
    itemUnits: ['each', 'hour', 'day', 'm', 'm2', 'm3', 'litre', 'kg', 'set'],
  },

  // The office header.
  branding: {
    title: 'Savvy Civils',
    subtitle: 'and Plumbing',
    badgeLetter: 'S',
    badgeColor: '#CC2525',
    showDiary: true,
    showCrm: true,
    showPartners: true,
    showMessages: true,
  },

  // The picture beside the login card, per login tab. Signed-out visitors can
  // read this part (and only this part) through login_screen().
  //   mode: 'artwork' (drawn) | 'picture' (uploaded) | 'none'
  //   image: path in the login-pictures bucket; style: 'cutout' | 'cover'
  loginScreen: {
    plumbing: { mode: 'artwork', image: '', style: 'cutout', color: '#CC2525' },
    holdings: { mode: 'artwork', image: '', style: 'cutout', color: '#0b86c2' },
  },

  themes: {
    // Used when a person has never picked a theme on this device (or always,
    // when lockChoice is on).
    defaults: { admin: 'light', viewer: 'light', technician: 'light' },
    allowed: ['light', 'midnight', 'savvy', 'forest'],
    lockChoice: false,
  },

  access: {
    // Hide menu entries whose page is still "Coming soon".
    hideUnfinished: false,
    // Keys are 'module:<Label>' or a page path like '/jobs/archives'.
    roles: {
      admin:  { denied: [] },
      viewer: { denied: [] },
    },
    // Per-person overrides: { [profileId]: { allow: [keys], deny: [keys] } }
    people: {},
  },

  quotes: {
    validDays: 30,
    lockStatuses: [],
    editRoles: ['admin', 'viewer'],
  },

  jobs: {
    completeByDays: 14,
    siteRadiusM: 150,
    lockStatuses: [],
    editRoles: ['admin', 'viewer'],
  },

  invoices: {
    dueDays: 30,
    lockStatuses: [],
    editRoles: ['admin', 'viewer'],
  },

  purchaseOrders: {
    termsDays: 30,
  },

  lists: {
    pageSize: 50,
  },

  assets: {
    loanDays: 7,
    recallNoticeDays: 2,
  },

  planner: {
    dayStart: 6,
    dayEnd: 20,
  },

  timesheets: {
    longShiftHours: 14,
  },

  technicianApp: {
    showSchedule: true,
    showTools: true,
    // ── Clock-in Button tab ──
    // Roles that get the floating clock button at all.
    clockButtonRoles: ['admin', 'technician', 'viewer'],
    // How each group proves it's them when they clock in or out (own day
    // clock and on-site clock): 'face' = facial recognition, 'photo' = a
    // selfie only. Technicians covers office viewers too; team members are
    // users who used to be team members. Screen only (src/shared/utils/clockMethod.js).
    clockMethod: { admin: 'face', technician: 'face', teamMember: 'photo' },
    // Who gets "Clock-in Casual" ('admin' | 'technician' | 'teamMember').
    // The database reads it too — keep in step with migration 20261202100000.
    casualClockInRoles: ['admin', 'technician', 'teamMember'],
    // Leader code clock-in: workers (former team members) scan their Team
    // Leader's QR when they clock in; flag only. The database reads these —
    // keep in step with leader_code_settings (migration 20261201100000).
    leaderCodeOn: true,
    leaderCodeDistance: 150,   // metres allowed between worker and leader
    // Who a technician sees in the clocked-in list on the floating clock
    // button (admins always see everyone). 'all' or 'own'.
    clockLeaders: 'all',     // Team Leaders: everyone, or only themselves
    clockAssistants: 'all',  // Assistants: everyone, or only the ones they clocked in
    // What a technician may do to team members on the clock button (admins
    // can always do everything). The database enforces the same rules — keep
    // these defaults in step with migration 20261130110000.
    //   Team Leaders (never team members):
    teamClockInLeaders: true,
    teamClockOutLeaders: 'own',  // 'all' | 'own' (ones they clocked in) | 'none'
    //   Users who used to be team members — never 'all':
    teamClockInFormer: true,
    teamClockOutFormer: 'none',  // 'own' | 'none'
    // What a Team Leader may do to OTHER users (people with a login) on the
    // clock button. Former team members never can. Keep in step with
    // migration 20261201090000.
    userClockInLeaders: 'all',   // 'all' (former team members too) | 'former' | 'none'
    userClockOutLeaders: 'own',  // 'all' | 'own' (ones they clocked in) | 'none'
    // Red-and-black pop-up shown before every clock-in from the clock button.
    clockNoticeOn: true,
    clockNotice: "🚨⚠️🚨⚠️🚨⚠️🚨⚠️🚨⚠️🚨⚠️\nPLEASE NOTE THAT EVERYONE NOW HAS THEIR OWN LOG-IN CREDENTIALS, PLEASE INFORM EACH ASSISTANT/LABOURER/PAINTER/PLUMBER/TILER TO CLOCK-IN ON THEIR OWN CELL PHONES or please allow them to use your phone to clock themselves in.\n🚨⚠️🚨⚠️🚨⚠️🚨⚠️🚨⚠️🚨⚠️",
  },
}

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)

// Deep merge of saved values over the defaults. Arrays and scalars from the
// saved copy replace the default outright; values of the wrong type are ignored
// so a hand-edited import can't break a screen.
export function mergeSettings(saved, defaults = DEFAULT_SETTINGS) {
  if (!isPlainObject(saved)) return structuredClone(defaults)
  const out = {}
  for (const [key, def] of Object.entries(defaults)) {
    const value = saved[key]
    if (value === undefined) out[key] = structuredClone(def)
    else if (isPlainObject(def)) {
      // Open-ended maps (people overrides, per-role lists) keep keys the
      // defaults don't list.
      if (Object.keys(def).length === 0) out[key] = isPlainObject(value) ? structuredClone(value) : {}
      else out[key] = mergeSettings(value, def)
    } else if (Array.isArray(def)) out[key] = Array.isArray(value) ? [...value] : [...def]
    else if (typeof def === typeof value) out[key] = value
    else out[key] = def
  }
  // Keep per-role entries for roles the defaults don't name (future roles).
  if (defaults === DEFAULT_SETTINGS.access.roles && isPlainObject(saved)) {
    for (const [k, v] of Object.entries(saved)) if (!(k in out) && isPlainObject(v)) out[k] = structuredClone(v)
  }
  return out
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// Only what differs from the defaults, so the saved row stays small and a
// default changed in code later still reaches everyone who never touched it.
export function pruneDefaults(value, defaults = DEFAULT_SETTINGS) {
  const out = {}
  for (const [key, def] of Object.entries(defaults)) {
    const v = value?.[key]
    if (v === undefined || same(v, def)) continue
    if (isPlainObject(def) && Object.keys(def).length > 0 && defaults !== DEFAULT_SETTINGS.access.roles) {
      const inner = pruneDefaults(v, def)
      if (Object.keys(inner).length) out[key] = inner
    } else out[key] = structuredClone(v)
  }
  return out
}

export const settingsEqual = same

// Reads 'quotes.validDays' style paths.
export function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)
}

export function setPath(obj, path, value) {
  const keys = path.split('.')
  const next = structuredClone(obj)
  let o = next
  keys.slice(0, -1).forEach(k => { o[k] = isPlainObject(o[k]) ? o[k] : {}; o = o[k] })
  o[keys.at(-1)] = value
  return next
}
