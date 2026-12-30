import {
  Building2, PanelTop, Palette, ShieldCheck, FileText, Briefcase,
  Receipt, Rows3, Smartphone, DatabaseBackup, FileType2, MessageCircle,
  Percent, ListChecks, Package, CalendarClock, Clock, Calculator, Image,
} from 'lucide-react'
import { QUOTE_STATUS_OPTIONS, JOB_STATUS_OPTIONS, INVOICE_STATUS_OPTIONS } from './settingsDefaults'

// The tabs of Settings › General Settings, in rail order. A tab either lists
// plain `groups` of fields (drawn by SettingsField) or names a `panel` with its
// own screen. `keys` are the settings it owns, for "Reset this tab": top-level
// names, or dotted paths when two tabs share one top-level object.
// Field `key`s are paths into the settings object.

const EDIT_ROLE_OPTIONS = [['admin', 'Admins'], ['viewer', 'Viewers']]

const daysField = (key, label, help) => ({ key, label, help, type: 'number', min: 0, max: 365, suffix: 'days' })

export const SECTIONS = [
  {
    id: 'company',
    group: 'General',
    label: 'Company & Letterhead',
    icon: Building2,
    blurb: 'Your company details as printed on the top-right of every quote, invoice, purchase order and signed-policy PDF.',
    keys: ['company'],
    groups: [
      {
        title: 'Letterhead',
        fields: [
          { key: 'company.name',    label: 'Company name', type: 'text', help: 'Printed in capitals at the top of every document.' },
          { key: 'company.address', label: 'Address', type: 'textarea', rows: 6, help: 'One line per row. Also the default “deliver to” address on purchase orders.' },
          { key: 'company.tel',     label: 'Telephone', type: 'text' },
          { key: 'company.fax',     label: 'Fax', type: 'text', help: 'Left out of the PDF when empty.' },
          { key: 'company.email',   label: 'Email', type: 'text' },
          { key: 'company.web',     label: 'Website', type: 'text' },
        ],
      },
      {
        title: 'Registration',
        fields: [
          { key: 'company.regNo', label: 'Company registration no.', type: 'text' },
          { key: 'company.vatNo', label: 'VAT number', type: 'text' },
        ],
      },
    ],
  },
  {
    id: 'branding',
    group: 'General',
    label: 'Header & Branding',
    icon: PanelTop,
    blurb: 'What the top bar of the office app shows.',
    keys: ['branding'],
    groups: [
      {
        title: 'Logo',
        fields: [
          { key: 'branding.badgeLetter', label: 'Badge letter', type: 'text', maxLength: 2, help: 'The letter on the coloured square, top-left.' },
          { key: 'branding.badgeColor',  label: 'Badge colour', type: 'color' },
          { key: 'branding.title',       label: 'Name — first line', type: 'text' },
          { key: 'branding.subtitle',    label: 'Name — second line', type: 'text' },
        ],
      },
      {
        title: 'Header shortcuts',
        fields: [
          { key: 'branding.showDiary',    label: 'My Diary button', type: 'toggle' },
          { key: 'branding.showCrm',      label: 'CRM button', type: 'toggle' },
          { key: 'branding.showPartners', label: 'Partners button', type: 'toggle' },
          { key: 'branding.showMessages', label: 'Messages icon', type: 'toggle' },
        ],
      },
    ],
  },
  {
    id: 'login',
    group: 'General',
    label: 'Login Screen',
    icon: Image,
    blurb: 'The picture and colour on each tab of the login page.',
    keys: ['loginScreen'],
    panel: 'login',
    keywords: 'login sign in picture photo image upload background colour color artwork holdings plumbing',
  },
  {
    id: 'themes',
    group: 'General',
    label: 'Themes',
    icon: Palette,
    blurb: 'Which colour theme each role starts on, which themes people may pick, or one theme for everybody.',
    keys: ['themes'],
    panel: 'themes',
    keywords: 'theme colour color dark light midnight savvy forest daylight lock default',
  },
  {
    id: 'access',
    group: 'General',
    label: 'Page Access',
    icon: ShieldCheck,
    blurb: 'Who sees which menu and page. Hide a whole module or single pages per role, then give or take away pages for one person.',
    keys: ['access'],
    panel: 'access',
    keywords: 'access permission rights role viewer admin menu hide page module person user coming soon unfinished',
  },
  {
    id: 'templates',
    group: 'Documents',
    label: 'Document Templates',
    icon: FileType2,
    blurb: 'Layout, wording and T’s & C’s of the quote, invoice and purchase order PDFs. Preview any of them with sample data before you save.',
    keys: ['documents'],
    panel: 'templates',
    keywords: 'template pdf layout quote invoice purchase order po title logo badge bbbee iopsa status tax column technicians notes colour color footer page numbers terms conditions t&c ts cs warranty banking bank details default notes default terms',
  },
  {
    id: 'messages',
    group: 'Documents',
    label: 'Messages',
    icon: MessageCircle,
    blurb: 'The WhatsApp messages the app writes for you when sending quotes, payment links and receipts.',
    keys: ['messages'],
    groups: [
      {
        title: 'WhatsApp',
        fields: [
          { key: 'messages.quoteWhatsapp', label: 'Sending a quote', type: 'message', rows: 4 },
          { key: 'messages.invoiceWhatsapp', label: 'Sending an invoice payment link', type: 'message', rows: 4 },
          { key: 'messages.receiptWhatsapp', label: 'Thanking for a payment', type: 'message', rows: 4 },
        ],
      },
    ],
  },
  {
    id: 'quotes',
    group: 'Modules',
    label: 'Quotes',
    icon: FileText,
    blurb: 'Defaults for new quotes and who may edit them.',
    keys: ['quotes'],
    groups: [
      {
        title: 'New quotes',
        fields: [daysField('quotes.validDays', 'Valid for', 'Sets “Valid until” on a new quote this many days after the issue date.')],
      },
      {
        title: 'Editing',
        fields: [
          { key: 'quotes.editRoles',    label: 'Who can edit quotes', type: 'checks', options: EDIT_ROLE_OPTIONS },
          { key: 'quotes.lockStatuses', label: 'Lock editing once a quote is', type: 'checks', options: QUOTE_STATUS_OPTIONS, help: 'Hides the Edit button on quotes in these statuses.' },
        ],
      },
    ],
  },
  {
    id: 'jobs',
    group: 'Modules',
    label: 'Jobs',
    icon: Briefcase,
    blurb: 'Defaults for new jobs and who may edit them.',
    keys: ['jobs'],
    groups: [
      {
        title: 'New jobs',
        fields: [
          daysField('jobs.completeByDays', 'Complete within', 'Sets “Complete by” on a new job this many days after the start date.'),
          {
            key: 'jobs.siteRadiusM', label: 'Site check-in radius', type: 'number', min: 25, max: 5000, suffix: 'metres',
            help: 'How close a technician must be to the site pin for clock-in to count as “on site”, unless a job sets its own.',
          },
        ],
      },
      {
        title: 'Editing',
        fields: [
          { key: 'jobs.editRoles',    label: 'Who can edit jobs', type: 'checks', options: EDIT_ROLE_OPTIONS },
          { key: 'jobs.lockStatuses', label: 'Lock editing once a job is', type: 'checks', options: JOB_STATUS_OPTIONS, help: 'Hides the Edit button on jobs in these statuses.' },
        ],
      },
    ],
  },
  {
    id: 'invoices',
    group: 'Modules',
    label: 'Invoices & POs',
    icon: Receipt,
    blurb: 'Payment terms, purchase order terms and who may edit invoices.',
    keys: ['invoices', 'purchaseOrders'],
    groups: [
      {
        title: 'New invoices',
        fields: [daysField('invoices.dueDays', 'Payment due after', 'Sets the due date on a new invoice.')],
      },
      {
        title: 'Editing',
        fields: [
          { key: 'invoices.editRoles',    label: 'Who can edit invoices', type: 'checks', options: EDIT_ROLE_OPTIONS },
          { key: 'invoices.lockStatuses', label: 'Lock editing once an invoice is', type: 'checks', options: INVOICE_STATUS_OPTIONS, help: 'Hides the Edit button on invoices in these statuses.' },
        ],
      },
      {
        title: 'Purchase orders',
        fields: [daysField('purchaseOrders.termsDays', 'Default payment terms', 'Pre-fills the terms and due date on a new purchase order.')],
      },
    ],
  },
  {
    id: 'pricing',
    group: 'Modules',
    label: 'Tax & Pricing',
    icon: Percent,
    blurb: 'Tax used on new line items and catalogue items.',
    keys: ['pricing'],
    groups: [
      {
        title: 'Tax',
        fields: [{
          key: 'pricing.vatRate', label: 'Default VAT rate', type: 'number', min: 0, max: 100, suffix: '%',
          help: 'Pre-filled on new quote / invoice / PO lines, new catalogue items and extra charges added when completing a job. Existing records keep their rate.',
        }],
      },
    ],
  },
  {
    id: 'dropdowns',
    group: 'Modules',
    label: 'Drop-down Choices',
    icon: ListChecks,
    blurb: 'The choices offered in drop-down lists. Records keep the value they were saved with, even if you remove it here.',
    keys: ['dropdowns'],
    groups: [
      {
        title: 'Lists',
        fields: [
          { key: 'dropdowns.jobTypes', label: 'Job types', type: 'list', help: 'New job, job details and the Jobs filter.' },
          { key: 'dropdowns.paymentTypes', label: 'Payment types', type: 'list', help: 'Completing a job, invoices, POs and their filters. “Payment Link” sends a PayFast link and is never offered for invoices or POs.' },
          { key: 'dropdowns.itemUnits', label: 'Units', type: 'list', help: 'Units for catalogue items (each, hour, m² …).' },
        ],
      },
    ],
  },
  {
    id: 'lists',
    group: 'Modules',
    label: 'Lists & Tables',
    icon: Rows3,
    blurb: 'How the list pages (jobs, quotes, invoices, customers, leads …) page through records.',
    keys: ['lists'],
    groups: [
      {
        title: 'Paging',
        fields: [
          {
            key: 'lists.pageSize', label: 'Rows loaded at a time', type: 'select', number: true,
            options: [[25, '25'], [50, '50'], [100, '100'], [200, '200']],
            help: 'Lists show this many records, then “Load more” fetches the next batch. Applies to jobs, quotes, invoices, purchase orders, customers, suppliers, leads, items and users.',
          },
        ],
      },
    ],
  },
  {
    id: 'assets',
    group: 'Modules',
    label: 'Items & Assets',
    icon: Package,
    blurb: 'Loan periods for tools and equipment handed to staff.',
    keys: ['assets'],
    groups: [
      {
        title: 'Asset loans',
        fields: [
          daysField('assets.loanDays', 'Due back after', 'When an asset is handed over, it is due back this many days later.'),
          daysField('assets.recallNoticeDays', 'Recall notice', 'When an asset is recalled, the holder has this many days to return it.'),
        ],
      },
    ],
  },
  {
    id: 'planner',
    group: 'Modules',
    label: 'Planner & Timesheets',
    icon: CalendarClock,
    blurb: 'Working hours on the Time Planner and when a clock-in looks too long.',
    keys: ['planner', 'timesheets'],
    groups: [
      {
        title: 'Time Planner',
        fields: [
          { key: 'planner.dayStart', label: 'Day starts at', type: 'select', number: true, options: Array.from({ length: 13 }, (_, h) => [h, `${String(h).padStart(2, '0')}:00`]) },
          { key: 'planner.dayEnd', label: 'Day ends at', type: 'select', number: true, options: Array.from({ length: 12 }, (_, i) => [i + 13, `${i + 13}:00`]) },
        ],
      },
      {
        title: 'Timesheets',
        fields: [{
          key: 'timesheets.longShiftHours', label: 'Flag clock-ins longer than', type: 'number', min: 4, max: 48, suffix: 'hours',
          help: 'Casual clock-ins over this length get a warning (usually a forgotten clock-out).',
        }],
      },
    ],
  },
  {
    id: 'technicianApp',
    group: 'App',
    label: 'Technician App',
    icon: Smartphone,
    blurb: 'Tabs on the technician portal and phone app. My Jobs and Profile are always shown. The floating clock button has its own tab: Clock-in Button.',
    keys: ['technicianApp.showSchedule', 'technicianApp.showTools'],
    groups: [
      {
        title: 'Bottom tabs',
        fields: [
          { key: 'technicianApp.showSchedule', label: 'Schedule tab', type: 'toggle' },
          { key: 'technicianApp.showTools',    label: 'Tools & Vehicle tab', type: 'toggle' },
        ],
      },
    ],
  },
  {
    id: 'clockButton',
    group: 'App',
    label: 'Clock-in Button',
    icon: Clock,
    blurb: 'The floating clock button: who gets it, who they see clocked in, and who may clock whom in and out. Team Leaders are users who were never team members; former team members are users converted with "Make user". Admins always see everyone and can clock anyone in or out, and the database enforces the clock-in and clock-out rules too.',
    keywords: 'clock in out shift floating bubble button team leader former team member assistant notice',
    // Its settings live under technicianApp (the database reads them there).
    keys: [
      'technicianApp.clockButtonRoles', 'technicianApp.clockLeaders', 'technicianApp.clockAssistants',
      'technicianApp.teamClockInLeaders', 'technicianApp.teamClockOutLeaders',
      'technicianApp.teamClockInFormer', 'technicianApp.teamClockOutFormer',
      'technicianApp.userClockInLeaders', 'technicianApp.userClockOutLeaders',
      'technicianApp.clockNoticeOn', 'technicianApp.clockNotice',
      'technicianApp.leaderCodeOn', 'technicianApp.leaderCodeDistance',
      'technicianApp.clockMethod', 'technicianApp.casualClockInRoles',
    ],
    groups: [
      {
        title: 'The button',
        fields: [
          {
            key: 'technicianApp.clockButtonRoles', label: 'Who gets the clock button', type: 'checks',
            options: [['admin', 'Admins'], ['technician', 'Technicians'], ['viewer', 'Office (viewers)']],
            help: 'Untick a role to hide the floating clock button from them. They then cannot clock themselves in from the app, so leave Technicians ticked unless someone else clocks them in.',
          },
        ],
      },
      {
        title: 'How people clock in — facial recognition or photo',
        fields: [
          {
            key: 'technicianApp.clockMethod.admin', label: 'Admins', type: 'select',
            options: [['face', 'Facial recognition (matched to their face on file)'], ['photo', 'Photo only (a selfie, nothing matched)']],
          },
          {
            key: 'technicianApp.clockMethod.technician', label: 'Technicians (Team Leaders and office)', type: 'select',
            options: [['face', 'Facial recognition (matched to their face on file)'], ['photo', 'Photo only (a selfie, nothing matched)']],
          },
          {
            key: 'technicianApp.clockMethod.teamMember', label: 'Team members (with a log-in)', type: 'select',
            options: [['face', 'Facial recognition (matched to their face on file)'], ['photo', 'Photo only (a selfie, nothing matched)']],
            help: 'Used for their own clock-in and clock-out, on the clock button, the profile pages, the Team Member app and on-site clock-ins. Facial recognition asks first-timers to set up their face, then matches it every time (a mismatch is flagged, never blocked). Photo only keeps a selfie for the office to look at. Team members still need their Team Leader\'s approval when that is switched on. Photos and face results show on Clock-in Review.',
          },
        ],
      },
      {
        title: 'Leader code (proof they were with their Team Leader)',
        fields: [
          {
            key: 'technicianApp.leaderCodeOn', label: 'Workers scan their Team Leader\'s code', type: 'toggle',
            help: 'Former team members (assistants, labourers, casuals with a login) scan a QR code on their Team Leader\'s phone after their selfie, or type the 4 digits under it. Team Leaders get "My clock-in code" on their clock button. Nobody is ever stopped from clocking in: anything odd is flagged on Users › Clock-in Review.',
          },
          {
            key: 'technicianApp.leaderCodeDistance', label: 'How close to the Team Leader', type: 'number',
            min: 25, max: 5000, suffix: 'metres',
            help: 'Further than this from the leader\'s phone is flagged red ("Too far"). Phone GPS is often 20–50 m out, so keep it at 100 m or more.',
          },
        ],
      },
      {
        title: 'Who is clocked in (the list on the button)',
        fields: [
          {
            key: 'technicianApp.clockLeaders', label: 'Team Leaders a technician sees', type: 'select',
            options: [['all', 'Everyone'], ['own', 'Only themselves']],
          },
          {
            key: 'technicianApp.clockAssistants', label: 'Assistants a technician sees', type: 'select',
            options: [['all', 'Everyone'], ['own', 'Ones they clocked in']],
            help: 'Assistants / Labourers / Painters / Tilers: team members, and users who used to be team members. "Ones they clocked in" hides people other technicians clocked in.',
          },
        ],
      },
      {
        title: 'Clocking in casuals',
        fields: [
          {
            key: 'technicianApp.casualClockInRoles', label: 'Who can clock in casuals', type: 'checks',
            options: [['admin', 'Admins'], ['technician', 'Technicians (Team Leaders)'], ['teamMember', 'Team members (with a log-in)']],
            help: 'Shows "Clock-in Casual" on the clock button (and on the Team Member app\'s home). They pick a casual from the list or add a new one, take their photo and pick the job. They can also clock out the casuals they clocked in. This works even when they may not clock in other team members.',
          },
        ],
      },
      {
        title: 'Clocking team members (no login)',
        fields: [
          {
            key: 'technicianApp.teamClockInLeaders', label: 'Team Leaders can clock in team members', type: 'toggle',
            help: 'Shows "Clock-in Team member" and "Drop-off and clock-in Team member".',
          },
          {
            key: 'technicianApp.teamClockOutLeaders', label: 'Team Leaders can clock out team members', type: 'select',
            options: [['all', 'Anyone'], ['own', 'Only people they clocked in'], ['none', 'Nobody']],
          },
          {
            key: 'technicianApp.teamClockInFormer', label: 'Former team members can clock in team members', type: 'toggle',
          },
          {
            key: 'technicianApp.teamClockOutFormer', label: 'Former team members can clock out team members', type: 'select',
            options: [['none', 'Nobody'], ['own', 'Only people they clocked in']],
            help: 'Former team members can never clock out someone another person clocked in.',
          },
        ],
      },
      {
        title: 'Clocking other users (people with a login)',
        fields: [
          {
            key: 'technicianApp.userClockInLeaders', label: 'Team Leaders can clock in other users', type: 'select',
            options: [['all', 'Any active user (former team members too)'], ['former', 'Only former team members'], ['none', 'Nobody']],
            help: 'Shows "Clock-in a user", for people who have their own login but are not clocking in on their own phone. Former team members can never clock in other users.',
          },
          {
            key: 'technicianApp.userClockOutLeaders', label: 'Team Leaders can clock out other users', type: 'select',
            options: [['all', 'Anyone'], ['own', 'Only users they clocked in'], ['none', 'Nobody']],
          },
        ],
      },
      {
        title: 'Clock-in notice',
        fields: [
          { key: 'technicianApp.clockNoticeOn', label: 'Show the notice', type: 'toggle', help: 'A big red-and-black pop-up before every clock-in from the clock button (own clock-in, team members and other users). People tap "I understand" to carry on.' },
          { key: 'technicianApp.clockNotice', label: 'Notice text', type: 'textarea', rows: 6 },
        ],
      },
    ],
  },
  {
    id: 'xero',
    group: 'Integrations',
    label: 'Xero',
    icon: Calculator,
    blurb: 'Send invoices from Savvy Works into Xero.',
    keys: [],
    panel: 'xero',
    keywords: 'xero accounting integration send invoice tax vat connect',
  },
  {
    id: 'sage',
    group: 'Integrations',
    label: 'Sage Accounting',
    icon: Calculator,
    blurb: 'Send invoices from Savvy Works into Sage Business Cloud Accounting (South Africa).',
    keys: [],
    panel: 'sage',
    keywords: 'sage accounting pastel integration send invoice tax vat api',
  },
  {
    id: 'backup',
    group: 'App',
    label: 'Backup & Reset',
    icon: DatabaseBackup,
    blurb: 'Export or import all settings, roll back to an earlier save, or start over from the defaults.',
    keys: [],
    panel: 'backup',
    keywords: 'backup export import restore history revision reset defaults',
  },
]

export const SECTION_BY_ID = Object.fromEntries(SECTIONS.map(s => [s.id, s]))

// Flat list for the rail's search box.
export const SEARCH_INDEX = SECTIONS.flatMap(s => [
  ...(s.groups ?? []).flatMap(g => g.fields.map(f => ({
    section: s.id, sectionLabel: s.label, key: f.key, label: f.label,
    text: `${f.label} ${f.help ?? ''} ${g.title} ${s.label}`.toLowerCase(),
  }))),
  ...(s.panel ? [{ section: s.id, sectionLabel: s.label, key: null, label: s.label, text: `${s.label} ${s.blurb} ${s.keywords ?? ''}`.toLowerCase() }] : []),
])

// Rail headings, in order.
export const SECTION_GROUPS = ['General', 'Documents', 'Modules', 'Integrations', 'App']
