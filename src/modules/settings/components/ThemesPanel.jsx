import { Check } from 'lucide-react'
import { THEMES } from '../../../shared/constants/themes'
import { ROLES, ROLE_LABELS } from '../settingsDefaults'
import { FieldRow, Group, Switch } from './SettingsControls'

function Swatch({ theme, size = 'md' }) {
  const p = theme.preview
  const h = size === 'sm' ? 'h-6 w-10' : 'h-12 w-full'
  return (
    <span className={`relative block overflow-hidden rounded border ${h}`} style={{ background: p.page, borderColor: p.line }}>
      <span className="block h-1/4" style={{ background: p.card, borderBottom: `1px solid ${p.line}` }} />
      <span className="absolute rounded-sm" style={{ left: '12%', right: '12%', top: '42%', height: '30%', background: p.card, border: `1px solid ${p.line}` }} />
      <span className="absolute rounded-full" style={{ left: '20%', width: '28%', top: '52%', height: size === 'sm' ? 2 : 4, background: p.accent }} />
    </span>
  )
}

function ThemeChoice({ options, value, onChange, disabled }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full">
      {options.map(t => {
        const on = t.id === value
        return (
          <button
            key={t.id}
            type="button"
            disabled={disabled}
            onClick={() => onChange(t.id)}
            className={`relative flex flex-col gap-1.5 rounded-lg border p-2 text-left transition-colors disabled:opacity-60
              ${on ? 'border-blue-600 bg-blue-50' : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'}`}
          >
            <Swatch theme={t} />
            <span className="text-xs font-semibold text-gray-800">{t.label}</span>
            {on && (
              <span className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-blue-600 text-white">
                <Check size={10} strokeWidth={3} />
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

export default function ThemesPanel({ draft, onChange, readOnly }) {
  const t = draft.themes
  const allowedThemes = THEMES.filter(th => t.allowed.includes(th.id))

  function toggleAllowed(id) {
    const next = t.allowed.includes(id) ? t.allowed.filter(x => x !== id) : [...t.allowed, id]
    if (next.length === 0) return // at least one theme must stay
    onChange('themes.allowed', THEMES.map(th => th.id).filter(x => next.includes(x)))
    // A role whose default was just switched off moves to the first allowed theme.
    ROLES.forEach(r => {
      if (!next.includes(t.defaults[r])) onChange(`themes.defaults.${r}`, next[0])
    })
  }

  return (
    <div className="space-y-5">
      <Group title="Available themes">
        <FieldRow
          label="Themes people can choose"
          help="Only these show in the theme picker (user menu and profile pages). At least one must stay on."
        >
          <div className="flex flex-wrap gap-2">
            {THEMES.map(th => {
              const on = t.allowed.includes(th.id)
              return (
                <label key={th.id}
                  className={`inline-flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-md border text-sm cursor-pointer select-none
                    ${on ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}
                    ${readOnly ? 'opacity-60 cursor-not-allowed' : ''}`}>
                  <input type="checkbox" className="accent-blue-600" checked={on} disabled={readOnly} onChange={() => toggleAllowed(th.id)} />
                  <Swatch theme={th} size="sm" />
                  {th.label}
                </label>
              )
            })}
          </div>
        </FieldRow>
        <FieldRow
          label="Same theme for everyone"
          help="On: everybody gets their role’s theme below and the picker is hidden. Off: the theme below is only the starting point; people can still pick their own on each device."
        >
          <Switch checked={t.lockChoice} onChange={v => onChange('themes.lockChoice', v)} disabled={readOnly} label="Same theme for everyone" />
        </FieldRow>
      </Group>

      <Group title={t.lockChoice ? 'Theme per role' : 'Starting theme per role'}>
        {ROLES.map(role => (
          <FieldRow key={role} id={`field-themes.defaults.${role}`} label={ROLE_LABELS[role]}
            help={role === 'technician' ? 'The technician portal and phone app.' : undefined}>
            <ThemeChoice options={allowedThemes} value={t.defaults[role]} disabled={readOnly}
              onChange={id => onChange(`themes.defaults.${role}`, id)} />
          </FieldRow>
        ))}
      </Group>
    </div>
  )
}
