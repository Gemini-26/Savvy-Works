import { useState } from 'react'
import { getPath } from '../settingsDefaults'
import { fillTemplate, MESSAGE_PLACEHOLDERS } from '../fillTemplate'

export const inputCls = 'w-full border border-gray-300 rounded-md px-3 py-2 text-sm bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-50 disabled:text-gray-500'

// On/Off switch in the style of a classic theme-options panel.
export function Switch({ checked, onChange, disabled, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-[68px] flex-shrink-0 items-center rounded-full border text-[10px] font-bold uppercase tracking-wider transition-colors disabled:opacity-60
        ${checked ? 'bg-blue-600 border-blue-600 text-white' : 'bg-gray-200 border-gray-300 text-gray-500'}`}
    >
      <span className={`absolute ${checked ? 'left-2.5' : 'right-2.5'}`}>{checked ? 'On' : 'Off'}</span>
      <span
        className={`absolute top-0.5 h-[22px] w-[22px] rounded-full bg-white shadow transition-all ${checked ? 'left-[42px]' : 'left-0.5'}`}
      />
    </button>
  )
}

// One option: label + help on the left, the control on the right.
export function FieldRow({ id, label, help, children, highlight }) {
  return (
    <div
      id={id}
      className={`grid gap-2 md:gap-6 md:grid-cols-[minmax(0,280px)_minmax(0,1fr)] px-5 py-4 border-t border-gray-100 first:border-t-0 transition-colors
        ${highlight ? 'bg-amber-50' : ''}`}
    >
      <div>
        <div className="text-sm font-semibold text-gray-800">{label}</div>
        {help && <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{help}</p>}
      </div>
      <div className="min-w-0 flex items-start">{children}</div>
    </div>
  )
}

export function Group({ title, children, aside }) {
  return (
    <section className="bg-white border border-gray-200 rounded-lg overflow-hidden">
      {title && (
        <div className="flex items-center justify-between gap-3 px-5 py-2.5 bg-gray-50 border-b border-gray-200">
          <h3 className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">{title}</h3>
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

export function Checks({ options, value, onChange, disabled }) {
  const toggle = v => onChange(value.includes(v) ? value.filter(x => x !== v) : [...value, v])
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(([v, label]) => {
        const on = value.includes(v)
        return (
          <label
            key={v}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md border text-sm cursor-pointer select-none transition-colors
              ${on ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}
              ${disabled ? 'opacity-60 cursor-not-allowed' : ''}`}
          >
            <input type="checkbox" className="accent-blue-600" checked={on} disabled={disabled} onChange={() => toggle(v)} />
            {label}
          </label>
        )
      })}
    </div>
  )
}

const toList = text => [...new Set(text.split(/\r?\n/).map(s => s.trim()).filter(Boolean))]

// One choice per line. The text is kept as typed while editing (so Enter can
// start a new line) and tidied into a list as it goes.
function ListField({ value, onChange, disabled }) {
  const [text, setText] = useState(value.join('\n'))
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    if (toList(text).join('\n') !== value.join('\n')) setText(value.join('\n'))
  }
  return (
    <div className="w-full">
      <textarea
        rows={Math.min(12, Math.max(4, value.length + 1))}
        value={text}
        disabled={disabled}
        onChange={e => { setText(e.target.value); onChange(toList(e.target.value)) }}
        onBlur={() => setText(toList(text).join('\n'))}
        className={inputCls}
      />
      <p className="text-[11px] text-gray-500 mt-1">One per line · {value.length} choice{value.length === 1 ? '' : 's'}</p>
    </div>
  )
}

const SAMPLE_VALUES = {
  customer: 'Thabo', ref: 'Q-00042', title: 'Geyser repair', total: 'R 3 450,00',
  valid_until: '19 Dec 2026', link: 'https://pay.example/abc', title_or_ref: 'Geyser repair',
}

function MessageField({ fieldKey, value, onChange, disabled, rows }) {
  const name = fieldKey.split('.').pop()
  const placeholders = MESSAGE_PLACEHOLDERS[name] ?? []
  return (
    <div className="w-full space-y-1.5">
      <textarea rows={rows ?? 4} value={value} disabled={disabled} onChange={e => onChange(e.target.value)} className={inputCls} />
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-[11px] text-gray-500 mr-1">Insert:</span>
        {placeholders.map(p => (
          <button key={p} type="button" disabled={disabled} onClick={() => onChange(`${value}{${p}}`)}
            className="px-1.5 py-0.5 rounded bg-gray-100 text-[11px] font-mono text-gray-700 hover:bg-gray-200 disabled:opacity-50">
            {`{${p}}`}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-gray-500">Text in [square brackets] is left out when the placeholder inside it is empty.</p>
      <div className="rounded-md bg-green-50 border border-green-200 px-3 py-2 text-xs text-green-900">
        <span className="font-semibold">Example: </span>{fillTemplate(value, SAMPLE_VALUES)}
      </div>
    </div>
  )
}

// Draws one field from settingsSections.js.
export function SettingsField({ field, draft, onChange, readOnly, highlight }) {
  const value = getPath(draft, field.key)
  const set = v => onChange(field.key, v)
  let control

  switch (field.type) {
    case 'toggle':
      control = <Switch checked={!!value} onChange={set} disabled={readOnly} label={field.label} />
      break
    case 'textarea':
      control = <textarea rows={field.rows ?? 4} value={value ?? ''} disabled={readOnly} onChange={e => set(e.target.value)} className={inputCls} />
      break
    case 'number':
      control = (
        <div className="flex items-center gap-2">
          <input
            type="number" min={field.min} max={field.max} value={value ?? ''} disabled={readOnly}
            onChange={e => {
              const n = e.target.value === '' ? field.min ?? 0 : Number(e.target.value)
              set(Math.max(field.min ?? -Infinity, Math.min(field.max ?? Infinity, Math.round(n))))
            }}
            className={`${inputCls} w-28`}
          />
          {field.suffix && <span className="text-sm text-gray-500">{field.suffix}</span>}
        </div>
      )
      break
    case 'color':
      control = (
        <div className="flex items-center gap-2">
          <input type="color" value={value} disabled={readOnly} onChange={e => set(e.target.value)}
            className="h-9 w-12 rounded border border-gray-300 bg-white p-0.5 cursor-pointer" />
          <input type="text" value={value} disabled={readOnly} maxLength={7}
            onChange={e => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && set(e.target.value)}
            className={`${inputCls} w-28 font-mono`} />
        </div>
      )
      break
    case 'select':
      control = (
        <select value={value} disabled={readOnly} onChange={e => set(field.number ? Number(e.target.value) : e.target.value)} className={`${inputCls} w-40`}>
          {field.options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      )
      break
    case 'checks':
      control = <Checks options={field.options} value={value ?? []} onChange={set} disabled={readOnly} />
      break
    case 'list':
      control = <ListField value={value ?? []} onChange={set} disabled={readOnly} />
      break
    case 'message':
      control = <MessageField fieldKey={field.key} value={value ?? ''} onChange={set} disabled={readOnly} rows={field.rows} />
      break
    default:
      control = <input type="text" value={value ?? ''} maxLength={field.maxLength} disabled={readOnly} onChange={e => set(e.target.value)} className={inputCls} />
  }

  return (
    <FieldRow id={`field-${field.key}`} label={field.label} help={field.help} highlight={highlight}>
      {control}
    </FieldRow>
  )
}
