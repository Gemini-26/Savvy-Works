import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Search, RotateCcw, Save, AlertTriangle, Eye, CheckCircle2, X } from 'lucide-react'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import { formatDateTime } from '../../../shared/utils/formatDate'
import { DEFAULT_SETTINGS, mergeSettings, pruneDefaults, getPath, setPath, settingsEqual } from '../settingsDefaults'
import { saveCompanySettings, useSettingsState } from '../settingsStore'
import { SECTIONS, SECTION_BY_ID, SEARCH_INDEX, SECTION_GROUPS } from '../settingsSections'
import { Group, SettingsField } from '../components/SettingsControls'
import ThemesPanel from '../components/ThemesPanel'
import LoginScreenPanel from '../components/LoginScreenPanel'
import PageAccessPanel from '../components/PageAccessPanel'
import BackupPanel from '../components/BackupPanel'
import TemplatesPanel from '../components/TemplatesPanel'
import SagePanel from '../components/SagePanel'
import XeroPanel from '../components/XeroPanel'

// Settings › General Settings — a theme-options style panel: tabs down the
// left, options on the right, one Save for everything. The form edits a draft
// copy; nothing reaches the app until Save.
export default function GeneralSettingsPage() {
  const store = useSettingsState()
  const isAdmin = store.profile?.role === 'admin'
  const readOnly = !isAdmin

  const [params, setParams] = useSearchParams()
  const tab = SECTION_BY_ID[params.get('tab')] ? params.get('tab') : SECTIONS[0].id
  const section = SECTION_BY_ID[tab]

  const [draft, setDraft] = useState(store.settings)
  const [base, setBase] = useState(store.settings)
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState(null)

  const dirty = useMemo(() => !settingsEqual(pruneDefaults(draft), pruneDefaults(base)), [draft, base])

  // The saved copy changed (first load finished, or a save): follow it unless
  // the admin has unsaved edits in progress.
  // (Adjusting state during render, React's recommended pattern for this.)
  if (store.settings !== base) {
    setBase(store.settings)
    if (!dirty) setDraft(store.settings)
  }

  useEffect(() => {
    if (!dirty) return undefined
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // After jumping to a search result, bring the field into view.
  useEffect(() => {
    if (!highlight) return undefined
    const el = document.getElementById(`field-${highlight}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    const t = setTimeout(() => setHighlight(null), 2200)
    return () => clearTimeout(t)
  }, [highlight, tab])

  // On phones the rail is a sideways strip: keep the open tab in view.
  useEffect(() => {
    document.querySelector(`[data-settings-tab="${tab}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [tab])

  const onChange = (key, value) => setDraft(d => setPath(d, key, value))
  const goTab = id => setParams(p => { const n = new URLSearchParams(p); n.set('tab', id); return n }, { replace: true })

  function resetTab() {
    setDraft(d => {
      let next = d
      section.keys.forEach(k => { next = setPath(next, k, structuredClone(getPath(DEFAULT_SETTINGS, k))) })
      return next
    })
    setNotice({ ok: true, text: `${section.label} is back to the defaults in the form. Press Save changes to apply.` })
  }

  async function save() {
    setSaving(true)
    setNotice(null)
    try {
      await saveCompanySettings(pruneDefaults(draft))
      setNotice({ ok: true, text: 'Settings saved. Everyone gets them the next time their app loads.' })
    } catch (err) {
      setNotice({ ok: false, text: err.message || 'Could not save the settings.' })
    } finally {
      setSaving(false)
    }
  }

  const results = query.trim()
    ? SEARCH_INDEX.filter(r => query.trim().toLowerCase().split(/\s+/).every(w => r.text.includes(w)))
    : null

  const changedTabs = new Set(SECTIONS.filter(s => s.keys.some(k => !settingsEqual(getPath(draft, k), getPath(base, k)))).map(s => s.id))
  const customisedTabs = new Set(SECTIONS.filter(s => s.keys.some(k => !settingsEqual(getPath(base, k), getPath(DEFAULT_SETTINGS, k)))).map(s => s.id))

  return (
    <PageContainer>
      <PageHeader
        title="General Settings"
        subtitle={store.updatedAt
          ? `Last saved ${formatDateTime(store.updatedAt)}${store.updatedBy ? ` by ${store.updatedBy}` : ''}`
          : 'Company-wide options. Everything starts on the defaults the app has always used.'}
      />

      {store.missingTable && (
        <div className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
          <p>The settings table isn’t in the database yet, so the app is running on the defaults and Save won’t work. Apply migration <code className="font-mono">20261119090000_company_settings.sql</code> first.</p>
        </div>
      )}
      {readOnly && (
        <div className="flex gap-2 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-600">
          <Eye size={16} className="flex-shrink-0 mt-0.5" />
          <p>You can look around, but only admins can change General Settings.</p>
        </div>
      )}

      <div className="flex flex-col lg:flex-row bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
        {/* ── Left rail ─────────────────────────────────────────────── */}
        <aside className="lg:w-64 flex-shrink-0 bg-gray-50 border-b lg:border-b-0 lg:border-r border-gray-200">
          <div className="p-3 border-b border-gray-200">
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search options…"
                className="w-full rounded-md border border-gray-300 bg-white pl-8 pr-7 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {query && (
                <button type="button" onClick={() => setQuery('')} aria-label="Clear search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-gray-400 hover:text-gray-600">
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          {results ? (
            <ul className="p-2 max-h-80 lg:max-h-none overflow-y-auto">
              {results.length === 0 && <li className="px-3 py-4 text-sm text-gray-500">Nothing matches “{query}”.</li>}
              {results.map(r => (
                <li key={`${r.section}-${r.key ?? 'panel'}`}>
                  <button type="button"
                    onClick={() => { goTab(r.section); setHighlight(r.key); setQuery('') }}
                    className="w-full text-left px-3 py-2 rounded-md hover:bg-white">
                    <div className="text-sm font-medium text-gray-800">{r.label}</div>
                    <div className="text-[11px] text-gray-500">{r.sectionLabel}</div>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <nav className="flex lg:flex-col gap-1 p-2 overflow-x-auto">
              {SECTION_GROUPS.flatMap(group => [
                <div key={'h-' + group} className="hidden lg:block px-3 pt-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-gray-400 first:pt-1">{group}</div>,
                ...SECTIONS.filter(s => s.group === group).map(s => {
                const Icon = s.icon
                const active = s.id === tab
                return (
                  <button key={s.id} type="button" data-settings-tab={s.id} onClick={() => goTab(s.id)}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-md text-sm whitespace-nowrap text-left transition-colors border-l-[3px]
                      ${active ? 'bg-white text-blue-700 font-semibold border-blue-600 shadow-sm' : 'text-gray-600 border-transparent hover:bg-white hover:text-gray-900'}`}>
                    <Icon size={16} className={active ? 'text-blue-600' : 'text-gray-400'} />
                    <span className="flex-1">{s.label}</span>
                    {changedTabs.has(s.id)
                      ? <span title="Unsaved changes" className="h-2 w-2 rounded-full bg-amber-500" />
                      : customisedTabs.has(s.id) && <span title="Changed from the defaults" className="h-2 w-2 rounded-full bg-blue-400" />}
                  </button>
                )
              }),
              ])}
            </nav>
          )}
        </aside>

        {/* ── Options ───────────────────────────────────────────────── */}
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 border-b border-gray-200">
            <div className="flex items-start gap-3 min-w-0">
              <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <section.icon size={18} />
              </span>
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-gray-900">{section.label}</h2>
                <p className="text-sm text-gray-500">{section.blurb}</p>
              </div>
            </div>
            {section.keys.length > 0 && (
              <button type="button" onClick={resetTab} disabled={readOnly}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border border-gray-300 text-gray-600 hover:bg-gray-50 disabled:opacity-50">
                <RotateCcw size={13} /> Reset this tab
              </button>
            )}
          </div>

          <div className="p-4 md:p-5 space-y-5 bg-gray-50/50">
            {notice && (
              <div className={`flex items-center gap-2 rounded-md px-4 py-2.5 text-sm border
                ${notice.ok ? 'bg-green-50 text-green-800 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
                {notice.ok ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
                <span className="flex-1">{notice.text}</span>
                <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="opacity-60 hover:opacity-100"><X size={14} /></button>
              </div>
            )}

            {section.panel === 'themes' && <ThemesPanel draft={draft} onChange={onChange} readOnly={readOnly} />}
            {section.panel === 'login' && <LoginScreenPanel draft={draft} onChange={onChange} readOnly={readOnly} />}
            {section.panel === 'templates' && <TemplatesPanel draft={draft} onChange={onChange} readOnly={readOnly} />}
            {section.panel === 'xero' && <XeroPanel isAdmin={isAdmin} />}
            {section.panel === 'sage' && <SagePanel isAdmin={isAdmin} />}
            {section.panel === 'access' && <PageAccessPanel draft={draft} onChange={onChange} readOnly={readOnly} />}
            {section.panel === 'backup' && (
              <BackupPanel draft={draft} replaceDraft={d => setDraft(mergeSettings(d))} readOnly={readOnly} isAdmin={isAdmin} />
            )}
            {section.groups?.map(g => (
              <Group key={g.title} title={g.title}>
                {g.fields.map(f => (
                  <SettingsField key={f.key} field={f} draft={draft} onChange={onChange} readOnly={readOnly} highlight={highlight === f.key} />
                ))}
              </Group>
            ))}
          </div>
        </div>
      </div>

      {/* ── Save bar ─────────────────────────────────────────────────── */}
      {dirty && !readOnly && (
        <div className="sticky bottom-3 z-30" data-clock-avoid>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-lg">
            <span className="flex items-center gap-2 text-sm text-gray-700">
              <span className="h-2 w-2 rounded-full bg-amber-500" /> You have unsaved changes
            </span>
            <div className="flex gap-2">
              <button type="button" onClick={() => { setDraft(base); setNotice(null) }} disabled={saving}
                className="px-4 py-2 rounded-md text-sm font-medium border border-gray-300 text-gray-600 hover:bg-gray-50 disabled:opacity-50">
                Discard
              </button>
              <button type="button" onClick={save} disabled={saving}
                className="inline-flex items-center gap-1.5 bg-blue-600 text-white px-4 py-2 rounded-md text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
                <Save size={15} /> {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </PageContainer>
  )
}
