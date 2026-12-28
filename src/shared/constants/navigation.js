import {
  Target, FileText, Briefcase, Calendar, FolderKanban,
  DollarSign, Users, Package, Receipt, UserCircle2,
  BarChart2, FolderOpen, Settings, Calculator,
} from 'lucide-react'

// ─────────────────────────────────────────────────────────────────────────────
// Full office navigation — mirrors menu.txt. The header (components/Layout.jsx)
// draws it, and Settings › General Settings › Page Access lists it so an admin
// can hide modules or single pages per role / person. Each top-level entry is
// a "module"; `prefixes` are the URL starts that belong to it (so detail pages
// like /quotes/123 follow their module's access).
// ─────────────────────────────────────────────────────────────────────────────
export const NAV = [
  {
    label: 'Leads', icon: Target, color: 'text-green-600',
    children: [
      { label: 'New Lead',         path: '/leads/new' },
      { label: 'All Leads',        path: '/leads/all' },
      { label: 'My Leads',         path: '/leads/my' },
      { label: 'Unassigned Leads', path: '/leads/unassigned' },
      { label: 'Actioned Leads',   path: '/leads/actioned' },
      { label: 'Rejected Leads',   path: '/leads/rejected' },
      { label: 'Authorisation',    path: '/leads/authorisation' },
      { label: 'Converted Leads',  path: '/leads/converted' },
      { label: 'Search Leads',     path: '/leads/search' },
      { label: 'Lead Tasks',       path: '/leads/tasks' },
    ],
  },
  {
    label: 'Quotes', icon: FileText, color: 'text-teal-600',
    children: [
      { label: 'Dashboard',        path: '/quotes/dashboard' },
      { label: 'New Quote',        path: '/quotes/new' },
      { label: 'Draft Quotes',     path: '/quotes/draft' },
      { label: 'Actioned Quotes',  path: '/quotes/actioned' },
      { label: 'Call Back Quotes', path: '/quotes/callback' },
      { label: 'Accepted Quotes',  path: '/quotes/accepted' },
      { label: 'Converted Quotes', path: '/quotes/converted' },
      { label: 'Reminders',        path: '/quotes/reminders' },
      { label: 'Search Quotes',    path: '/quotes/search' },
      { label: 'Appointments',     path: '/quotes/appointments' },
      { label: 'New Recurring',    path: '/quotes/recurring/new' },
      { label: 'Recurring Quotes', path: '/quotes/recurring' },
    ],
  },
  {
    label: 'Jobs', icon: Briefcase, color: 'text-blue-600',
    children: [
      { label: 'Dashboard',          path: '/jobs/dashboard' },
      { label: "Today's Jobs",       path: '/jobs/today' },
      { label: 'New Job',           path: '/jobs/new' },
      { label: 'My Jobs',            path: '/my-jobs' },
      { label: 'Active Jobs',        path: '/jobs/active' },
      { label: 'Completed Jobs',     path: '/jobs/completed' },
      { label: 'Unassigned Jobs',    path: '/jobs/unassigned' },
      { label: 'Action Required',    path: '/jobs/action-required' },
      { label: 'Overdue Jobs',       path: '/jobs/overdue' },
      { label: 'Authorisation Jobs', path: '/jobs/authorisation' },
      { label: 'On Hold',            path: '/jobs/on-hold' },
      { label: 'Search Jobs',        path: '/jobs/search' },
      { label: 'User Appointments',  path: '/jobs/appointments/user' },
      { label: 'Team Appointments',  path: '/jobs/appointments/team' },
      { label: 'New Recurring Job',  path: '/jobs/recurring/new' },
      { label: 'Recurring Jobs',     path: '/jobs/recurring' },
      { label: 'Archives',           path: '/jobs/archives' },
    ],
  },
  {
    label: 'Planner', icon: Calendar, color: 'text-indigo-600',
    children: [
      { label: 'Time Planner',     path: '/planner/time' },
      { label: 'Project Planner',  path: '/planner/project' },
      { label: 'Geo Planner',      path: '/planner/geo' },
      { label: 'Vehicle Tracking', path: '/planner/vehicles' },
      { label: 'Mobile Tracking',  path: '/planner/mobile' },
    ],
  },
  {
    label: 'Projects', icon: FolderKanban, color: 'text-purple-600',
    children: [
      { label: 'New Project',        path: '/projects/new' },
      { label: 'Active Projects',    path: '/projects/active' },
      { label: 'Inactive Projects',  path: '/projects/inactive' },
      { label: 'Completed Projects', path: '/projects/completed' },
    ],
  },
  {
    label: 'Finance', icon: DollarSign, color: 'text-violet-600',
    sections: [
      {
        heading: 'Invoices',
        items: [
          { label: 'Dashboard',          path: '/finance/invoices/dashboard' },
          { label: 'New Invoice',        path: '/finance/invoices/new' },
          { label: 'Draft Invoices',     path: '/finance/invoices/draft' },
          { label: 'Outstanding',        path: '/finance/invoices/outstanding' },
          { label: 'Overdue',            path: '/finance/invoices/overdue' },
          { label: 'Paid Invoices',      path: '/finance/invoices/paid' },
          { label: 'Search Invoices',    path: '/finance/invoices/search' },
          { label: 'Payments',           path: '/finance/payments' },
          { label: 'Account Statements', path: '/finance/invoices/statements' },
          { label: 'Reminders',          path: '/finance/invoices/reminders' },
          { label: 'New Recurring',      path: '/finance/invoices/recurring/new' },
          { label: 'Recurring Invoices', path: '/finance/invoices/recurring' },
        ],
      },
      {
        heading: 'Purchase Orders',
        items: [
          { label: 'Dashboard',          path: '/finance/po/dashboard' },
          { label: 'New Purchase Order', path: '/finance/po/new' },
          { label: 'Draft POs',          path: '/finance/po/draft' },
          { label: 'Awaiting Approval',  path: '/finance/po/awaiting' },
          { label: 'Approved POs',       path: '/finance/po/approved' },
          { label: 'Rejected POs',       path: '/finance/po/rejected' },
          { label: 'Actioned POs',       path: '/finance/po/actioned' },
          { label: 'Paid POs',           path: '/finance/po/paid' },
          { label: 'Search POs',         path: '/finance/po/search' },
          { label: 'Invoices Received',  path: '/finance/po/invoices-received' },
          { label: 'PO Statements',      path: '/finance/po/statements' },
          { label: 'New Recurring PO',   path: '/finance/po/recurring/new' },
          { label: 'Recurring POs',      path: '/finance/po/recurring' },
        ],
      },
    ],
  },
  {
    label: 'SavvySage', icon: Calculator, color: 'text-emerald-600',
    sections: [
      {
        heading: 'Customers',
        items: [
          { label: 'Overview',          path: '/savvysage/overview' },
          { label: 'Customer Payments', path: '/savvysage/payments' },
          { label: 'Credit Notes',      path: '/savvysage/credit-notes' },
          { label: 'Statements',        path: '/savvysage/statements' },
          { label: 'Who Owes Us',       path: '/savvysage/owed-to-us' },
        ],
      },
      {
        heading: 'Suppliers & Costs',
        items: [
          { label: 'Supplier Invoices', path: '/savvysage/bills' },
          { label: 'Supplier Payments', path: '/savvysage/supplier-payments' },
          { label: 'Who We Owe',        path: '/savvysage/we-owe' },
          { label: 'Expenses',          path: '/savvysage/expenses' },
        ],
      },
      {
        heading: 'Reports',
        items: [
          { label: 'VAT Report',        path: '/savvysage/vat' },
          { label: 'Money In and Out',  path: '/savvysage/money' },
        ],
      },
    ],
  },
  {
    label: 'Contacts', icon: Users, color: 'text-orange-600',
    sections: [
      {
        heading: 'Customers',
        items: [
          { label: 'New Customer',       path: '/contacts/customers/new' },
          { label: 'Active Customers',   path: '/contacts/customers/active' },
          { label: 'Inactive Customers', path: '/contacts/customers/inactive' },
          { label: 'Customer Logins',    path: '/contacts/customers/logins' },
        ],
      },
      {
        heading: 'Suppliers',
        items: [
          { label: 'New Supplier',       path: '/contacts/suppliers/new' },
          { label: 'Active Suppliers',   path: '/contacts/suppliers/active' },
          { label: 'Inactive Suppliers', path: '/contacts/suppliers/inactive' },
        ],
      },
    ],
  },
  {
    label: 'Items', icon: Package, color: 'text-amber-600',
    children: [
      { label: 'Product Categories',  path: '/items/categories' },
      { label: 'Products',            path: '/items/products' },
      { label: 'Product Groups',      path: '/items/groups' },
      { label: 'Catalogues',          path: '/items/catalogues' },
      { label: 'New Asset',           path: '/items/assets/new' },
      { label: 'Active Assets',       path: '/items/assets/active' },
      { label: 'Action Required',     path: '/items/assets/action-required' },
      { label: 'Inactive Assets',     path: '/items/assets/inactive' },
      { label: 'Asset Groups',        path: '/items/assets/groups' },
      { label: 'Asset Categories',    path: '/items/assets/categories' },
      { label: 'Asset Types',         path: '/items/assets/types' },
      { label: 'Asset Tags',          path: '/items/assets/tags' },
      { label: 'Asset Manufacturers', path: '/items/assets/manufacturers' },
      { label: 'Asset Models',        path: '/items/assets/models' },
    ],
  },
  {
    label: 'Expenses', icon: Receipt, color: 'text-red-600',
    children: [
      { label: 'Expenses', path: '/expenses' },
    ],
  },
  {
    label: 'Users', icon: UserCircle2, color: 'text-cyan-600',
    sections: [
      {
        heading: 'Users',
        items: [
          { label: 'New User',       path: '/users/new' },
          { label: 'Live Users',     path: '/users/live' },
          { label: 'Active Users',   path: '/users/active' },
          { label: 'Inactive Users', path: '/users/inactive' },
          { label: 'User Logs',      path: '/users/logs' },
          { label: 'Profile Audit Log', path: '/users/audit' },
          { label: 'Credential Vault',  path: '/users/credentials' },
          { label: 'Face Clock-in',  path: '/users/face' },
          { label: 'Clock-in Review', path: '/users/clock-review' },
        ],
      },
      {
        heading: 'Team Members',
        items: [
          { label: 'Live Team Members',     path: '/users/team/live' },
          { label: 'Active Team Members',   path: '/users/team/active' },
          { label: 'Inactive Team Members', path: '/users/team/inactive' },
          { label: 'Casual Clock-ins',      path: '/users/team/casuals' },
        ],
      },
      {
        heading: 'Time Off',
        items: [
          { label: 'Awaiting Approval',  path: '/users/timeoff/awaiting' },
          { label: 'Approved',           path: '/users/timeoff/approved' },
          { label: 'Declined',           path: '/users/timeoff/declined' },
          { label: 'All Time Off',       path: '/users/timeoff/all' },
          { label: 'Lone Worker Active', path: '/users/timeoff/lone-worker' },
        ],
      },
    ],
  },
  {
    label: 'Reports', icon: BarChart2, color: 'text-slate-600',
    sections: [
      {
        heading: 'Customers',
        items: [
          { label: 'Customer Profit',     path: '/reports/customers/profit' },
          { label: 'Customer Invoice',    path: '/reports/customers/invoice' },
          { label: 'Customer Complaints', path: '/reports/customers/complaints' },
          { label: 'Customer Job',        path: '/reports/customers/job' },
          { label: 'Customer Sites',      path: '/reports/customers/sites' },
        ],
      },
      {
        heading: 'Jobs',
        items: [
          { label: 'Job Summary',    path: '/reports/jobs/summary' },
          { label: 'Job Report',     path: '/reports/jobs/report' },
          { label: 'Recurring Jobs', path: '/reports/jobs/recurring' },
          { label: 'Job Costing',    path: '/reports/jobs/costing' },
          { label: 'Job Completion', path: '/reports/jobs/completion' },
          { label: 'Job Stats',      path: '/reports/jobs/stats' },
          { label: 'Job Variation',  path: '/reports/jobs/variation' },
          { label: 'Job User',       path: '/reports/jobs/user' },
        ],
      },
      {
        heading: 'Finance',
        items: [
          { label: 'Invoice Summary',  path: '/reports/invoices/summary' },
          { label: 'Invoice Report',   path: '/reports/invoices/report' },
          { label: 'Invoice Payments', path: '/reports/invoices/payments' },
          { label: 'Purchase Orders',  path: '/reports/po' },
        ],
      },
      {
        heading: 'Users & Assets',
        items: [
          { label: 'User Diary',         path: '/reports/users/diary' },
          { label: 'User Jobs',          path: '/reports/users/jobs' },
          { label: 'User Profit',        path: '/reports/users/profit' },
          { label: 'User Timesheets',    path: '/reports/users/timesheets' },
          { label: 'Asset Job Report',   path: '/reports/assets/jobs' },
          { label: 'Asset Productivity', path: '/reports/assets/productivity' },
        ],
      },
    ],
  },
  {
    label: 'File Manager', icon: FolderOpen, color: 'text-gray-600',
    children: [
      { label: 'Attachments',              path: '/files/attachments' },
      { label: 'Digital Documents',        path: '/files/documents' },
      { label: 'Policies & Signatures',    path: '/files/policies' },
      { label: 'Completed Questionnaires', path: '/files/questionnaires' },
    ],
  },
  {
    label: 'Settings', icon: Settings, color: 'text-gray-700',
    sections: [
      {
        heading: 'General',
        items: [
          { label: 'General Settings',  path: '/settings/general' },
          { label: 'Change Log',        path: '/settings/change-log' },
          { label: 'Change Requests',   path: '/settings/change-requests' },
          { label: 'Digital Documents', path: '/settings/documents' },
          { label: 'Questionnaires',    path: '/settings/questionnaires' },
          { label: 'Template Editor',   path: '/settings/templates' },
          { label: 'Custom Fields',     path: '/settings/custom-fields' },
          { label: 'Triggers',          path: '/settings/triggers' },
        ],
      },
      {
        heading: 'Module Settings',
        items: [
          { label: 'Lead Settings',     path: '/settings/leads' },
          { label: 'Quote Settings',    path: '/settings/quotes' },
          { label: 'Job Settings',      path: '/settings/jobs' },
          { label: 'Invoice Settings',  path: '/settings/invoices' },
          { label: 'Customer Settings', path: '/settings/customers' },
          { label: 'User Settings',     path: '/settings/users' },
          { label: 'CRM Settings',      path: '/settings/crm' },
        ],
      },
    ],
  },
]

// URL starts owned by each module, beyond what its menu items already cover.
const EXTRA_PREFIXES = {
  Jobs: ['/my-jobs'],
}

export function navItems(module) {
  if (module.children) return module.children
  if (module.sections) return module.sections.flatMap(s => s.items)
  return []
}

// '/quotes/draft' -> '/quotes'. Every module's pages share their first segment
// (Finance: /finance, Contacts: /contacts …), so that is the module's prefix.
function firstSegment(path) {
  return '/' + path.split('/').filter(Boolean)[0]
}

export const MODULE_PREFIXES = Object.fromEntries(NAV.map(m => [
  m.label,
  [...new Set([...navItems(m).map(i => firstSegment(i.path)), ...(EXTRA_PREFIXES[m.label] ?? [])])],
]))

// Which module a URL belongs to (null for /, /profile and other always-open pages).
export function moduleForPath(pathname) {
  const p = '/' + pathname.replace(/^\/+/, '')
  for (const [label, prefixes] of Object.entries(MODULE_PREFIXES)) {
    if (prefixes.some(pre => p === pre || p.startsWith(pre + '/'))) return label
  }
  return null
}

// Every page that has its own menu entry.
export const NAV_PATHS = new Set(NAV.flatMap(m => navItems(m).map(i => i.path)))

// Header shortcuts beside the user menu — they can be switched off in settings.
export const HEADER_SHORTCUTS = [
  { key: 'diary',    label: 'My Diary', path: '/diary' },
  { key: 'crm',      label: 'CRM',      path: '/crm' },
  { key: 'partners', label: 'Partners', path: '/partners' },
]
