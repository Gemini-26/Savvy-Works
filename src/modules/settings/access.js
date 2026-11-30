import { NAV, NAV_PATHS, moduleForPath, navItems } from '../../shared/constants/navigation'
import { getPath } from './settingsDefaults'

// Who may open which office page, from Settings › General Settings › Page Access.
//
// A key is either 'module:<Label>' (a whole top-level menu) or a menu page's
// path ('/jobs/archives'). For one key the answer is, in order:
//   1. the person's own override (allow / deny), if any
//   2. denied for their role → hidden
//   3. otherwise visible (new pages are visible until someone hides them)
// A page is open only if both its module and the page itself are open.
//
// This shapes the menu and blocks the screen. It is NOT database security —
// someone who is hidden from a page can still reach that data through any
// other screen that shows it, and the database rules (RLS) decide what they
// can actually read or change.

export const moduleKey = label => `module:${label}`

// Admins can never lock themselves out of the settings.
const ALWAYS_OPEN_FOR_ADMIN = new Set([moduleKey('Settings'), '/settings/general'])

export function keyDecision(settings, profile, key) {
  if (!profile) return { open: true, source: 'default' }
  if (profile.role === 'admin' && ALWAYS_OPEN_FOR_ADMIN.has(key)) return { open: true, source: 'locked' }

  const person = settings.access.people?.[profile.id]
  if (person?.deny?.includes(key)) return { open: false, source: 'person' }
  if (person?.allow?.includes(key)) return { open: true, source: 'person' }

  const denied = getPath(settings, `access.roles.${profile.role}.denied`) ?? []
  if (denied.includes(key)) return { open: false, source: 'role' }
  return { open: true, source: 'default' }
}

const isOpen = (settings, profile, key) => keyDecision(settings, profile, key).open

// Technicians use their own portal and never see the office menu, so these
// rules only apply to office roles.
export function canOpenPath(settings, profile, pathname) {
  if (!profile || profile.role === 'technician') return true
  const path = '/' + pathname.replace(/^\/+/, '').replace(/\/+$/, '')
  const module = moduleForPath(path)
  if (!module) return true
  if (!isOpen(settings, profile, moduleKey(module))) return false
  if (NAV_PATHS.has(path) && !isOpen(settings, profile, path)) return false
  return true
}

// The menu with hidden modules/pages (and optionally unfinished pages) removed.
// Modules left with nothing in them disappear too.
export function visibleNav(settings, profile, unfinished = new Set()) {
  const hideSoon = settings.access.hideUnfinished
  const keep = item =>
    isOpen(settings, profile, item.path) &&
    !(hideSoon && unfinished.has(item.path.replace(/^\//, '')))

  return NAV
    .filter(m => isOpen(settings, profile, moduleKey(m.label)))
    .map(m => {
      if (m.children) return { ...m, children: m.children.filter(keep) }
      return {
        ...m,
        sections: m.sections
          .map(s => ({ ...s, items: s.items.filter(keep) }))
          .filter(s => s.items.length > 0),
      }
    })
    .filter(m => navItems(m).length > 0)
}
