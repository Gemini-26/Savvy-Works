import { Fragment, useMemo, useState } from 'react'
import { ChevronRight, Lock, Users, User, Info } from 'lucide-react'
import { NAV, navItems } from '../../../shared/constants/navigation'
import { useProfiles } from '../../../shared/hooks/useProfiles'
import { OFFICE_ROLES, ROLE_LABELS } from '../settingsDefaults'
import { keyDecision, moduleKey } from '../access'
import { useSettingsState } from '../settingsStore'
import { FieldRow, Group, Switch } from './SettingsControls'

const LOCKED_FOR_ADMIN = new Set([moduleKey('Settings'), '/settings/general'])

function RoleBox({ checked, disabled, locked, dimmed, onChange, label }) {
  if (locked) {
    return (
      <span title="Admins always keep General Settings, so nobody gets locked out" className="inline-flex h-5 w-5 items-center justify-center text-gray-400">
        <Lock size={13} />
      </span>
    )
  }
  return (
    <input
      type="checkbox"
      aria-label={label}
      className={`h-4 w-4 accent-blue-600 cursor-pointer ${dimmed ? 'opacity-40' : ''}`}
      checked={checked}
      disabled={disabled}
      onChange={e => onChange(e.target.checked)}
    />
  )
}

// Inherit / Allow / Deny for one key and one person.
function PersonChoice({ value, onChange, disabled, inherited }) {
  const opts = [
    ['inherit', `Role (${inherited ? 'shown' : 'hidden'})`],
    ['allow', 'Show'],
    ['deny', 'Hide'],
  ]
  return (
    <div className="inline-flex rounded-md border border-gray-300 overflow-hidden text-xs">
      {opts.map(([v, label]) => (
        <button key={v} type="button" disabled={disabled} onClick={() => onChange(v)}
          className={`px-2.5 py-1 border-l border-gray-300 first:border-l-0 transition-colors disabled:opacity-60
            ${value === v
              ? v === 'deny' ? 'bg-red-600 text-white' : v === 'allow' ? 'bg-green-600 text-white' : 'bg-gray-700 text-white'
              : 'bg-white text-gray-600 hover:bg-gray-50'}`}>
          {label}
        </button>
      ))}
    </div>
  )
}

export default function PageAccessPanel({ draft, onChange, readOnly }) {
  const { unfinished } = useSettingsState()
  const [mode, setMode] = useState('roles')
  const [open, setOpen] = useState(() => new Set())
  const [personId, setPersonId] = useState('')
  const { profiles } = useProfiles(true)
  const officePeople = useMemo(() => profiles.filter(p => p.role !== 'technician'), [profiles])
  const person = officePeople.find(p => p.id === personId)

  const access = draft.access
  const denied = role => access.roles[role]?.denied ?? []
  const isShownForRole = (role, key) => !denied(role).includes(key)

  function setRole(role, key, show) {
    const list = denied(role).filter(k => k !== key)
    onChange(`access.roles.${role}`, { ...(access.roles[role] ?? {}), denied: show ? list : [...list, key] })
  }

  function personValue(key) {
    const o = access.people[personId]
    if (o?.deny?.includes(key)) return 'deny'
    if (o?.allow?.includes(key)) return 'allow'
    return 'inherit'
  }

  function setPerson(key, v) {
    const o = access.people[personId] ?? {}
    const allow = (o.allow ?? []).filter(k => k !== key)
    const deny = (o.deny ?? []).filter(k => k !== key)
    if (v === 'allow') allow.push(key)
    if (v === 'deny') deny.push(key)
    const people = { ...access.people }
    if (allow.length || deny.length) people[personId] = { allow, deny }
    else delete people[personId]
    onChange('access.people', people)
  }

  const toggleOpen = label => setOpen(s => {
    const n = new Set(s)
    if (n.has(label)) n.delete(label); else n.add(label)
    return n
  })

  const peopleWithOverrides = Object.keys(access.people)
    .map(id => ({ id, p: profiles.find(x => x.id === id), n: (access.people[id].allow?.length ?? 0) + (access.people[id].deny?.length ?? 0) }))
    .filter(x => x.n > 0)

  function renderRow({ label, itemKey, depth, module, soon }) {
    const isModule = depth === 0
    const expanded = open.has(label)
    const items = isModule ? navItems(module) : []
    return (
      <tr key={itemKey} className={`border-t border-gray-100 ${isModule ? 'bg-white' : 'bg-gray-50/60'}`}>
        <td className="py-2 pr-3" style={{ paddingLeft: isModule ? 12 : 40 }}>
          {isModule ? (
            <button type="button" onClick={() => toggleOpen(label)} className="flex items-center gap-2 text-sm font-semibold text-gray-800 hover:text-blue-700">
              <ChevronRight size={14} className={`transition-transform ${expanded ? 'rotate-90' : ''}`} />
              {module.icon && <module.icon size={14} className={module.color} />}
              {label}
              <span className="text-[11px] font-normal text-gray-400">{items.length} pages</span>
            </button>
          ) : (
            <span className="text-sm text-gray-700">
              {label}
              {soon && <span className="ml-2 text-[10px] font-semibold uppercase tracking-wide text-amber-700 bg-amber-100 rounded px-1.5 py-0.5">Coming soon</span>}
            </span>
          )}
        </td>

        {mode === 'roles' ? OFFICE_ROLES.map(role => {
          const moduleHidden = !isModule && !isShownForRole(role, moduleKey(module.label))
          return (
            <td key={role} className="py-2 px-3 text-center">
              <RoleBox
                label={`${label} for ${ROLE_LABELS[role]}`}
                checked={isShownForRole(role, itemKey)}
                locked={role === 'admin' && LOCKED_FOR_ADMIN.has(itemKey)}
                dimmed={moduleHidden}
                disabled={readOnly}
                onChange={v => setRole(role, itemKey, v)}
              />
            </td>
          )
        }) : (
          <td className="py-2 px-3 text-right">
            {person?.role === 'admin' && LOCKED_FOR_ADMIN.has(itemKey)
              ? <span className="inline-flex items-center gap-1 text-xs text-gray-400"><Lock size={12} /> Always on for admins</span>
              : <PersonChoice
                  value={personValue(itemKey)}
                  inherited={keyDecision({ ...draft, access: { ...access, people: {} } }, person, itemKey).open}
                  disabled={readOnly}
                  onChange={v => setPerson(itemKey, v)} />}
          </td>
        )}
      </tr>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-800">
        <Info size={15} className="flex-shrink-0 mt-0.5" />
        <p>
          Hidden pages drop out of the menu and show “No access” if someone opens the link. This shapes what people
          see — it doesn’t change what the database lets them read or change. Technicians use their own portal (see
          the Technician App tab), so this only covers office staff.
        </p>
      </div>

      <Group title="Menu">
        <FieldRow label="Hide “Coming soon” pages"
          help="Takes every menu entry whose page isn’t built yet out of the menu, for everyone.">
          <Switch checked={access.hideUnfinished} disabled={readOnly} label="Hide Coming soon pages"
            onChange={v => onChange('access.hideUnfinished', v)} />
        </FieldRow>
      </Group>

      <Group
        title="Who sees what"
        aside={
          <div className="inline-flex rounded-md border border-gray-300 overflow-hidden text-xs bg-white">
            <button type="button" onClick={() => setMode('roles')}
              className={`flex items-center gap-1 px-3 py-1 ${mode === 'roles' ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}>
              <Users size={12} /> By role
            </button>
            <button type="button" onClick={() => setMode('people')}
              className={`flex items-center gap-1 px-3 py-1 border-l border-gray-300 ${mode === 'people' ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}>
              <User size={12} /> By person
            </button>
          </div>
        }
      >
        {mode === 'people' && (
          <div className="px-5 py-3 border-b border-gray-100 space-y-2">
            <select value={personId} onChange={e => setPersonId(e.target.value)}
              className="w-full sm:w-80 border border-gray-300 rounded-md px-3 py-2 text-sm bg-white text-gray-900">
              <option value="">— Pick a person —</option>
              {officePeople.map(p => <option key={p.id} value={p.id}>{p.full_name} ({ROLE_LABELS[p.role] ?? p.role})</option>)}
            </select>
            {peopleWithOverrides.length > 0 && (
              <p className="text-xs text-gray-500">
                Has their own rules:{' '}
                {peopleWithOverrides.map(({ id, p, n }, i) => (
                  <span key={id}>
                    {i > 0 && ', '}
                    <button type="button" className="text-blue-700 hover:underline" onClick={() => setPersonId(id)}>
                      {p?.full_name ?? 'Former staff member'}
                    </button>{' '}({n})
                  </span>
                ))}
              </p>
            )}
          </div>
        )}

        {mode === 'people' && !person ? (
          <p className="px-5 py-8 text-center text-sm text-gray-500">Pick someone to give or take away pages just for them.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px]">
              <thead>
                <tr className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                  <th className="text-left py-2 px-3">Module / page</th>
                  {mode === 'roles'
                    ? OFFICE_ROLES.map(r => <th key={r} className="py-2 px-3 w-24 text-center">{ROLE_LABELS[r]}</th>)
                    : <th className="py-2 px-3 text-right">{person.full_name}</th>}
                </tr>
              </thead>
              <tbody>
                {NAV.map(m => (
                  <Fragment key={m.label}>
                    {renderRow({ label: m.label, itemKey: moduleKey(m.label), depth: 0, module: m })}
                    {open.has(m.label) && navItems(m).map(item => renderRow({
                      label: item.label, itemKey: item.path, depth: 1, module: m,
                      soon: unfinished.has(item.path.replace(/^\//, '')),
                    }))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Group>
    </div>
  )
}
