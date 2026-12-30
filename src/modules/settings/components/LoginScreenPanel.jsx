import { useEffect, useRef, useState } from 'react'
import { Check, Trash2, Upload } from 'lucide-react'
import LoginScene from '../../../shared/components/LoginScene'
import { loginPictureUrl } from '../../../shared/loginScreen'
import { DIVISIONS } from '../../../shared/division'
import { DEFAULT_SETTINGS } from '../settingsDefaults'
import { useSettingsState } from '../settingsStore'
import { deleteLoginPicture, listLoginPictures, uploadLoginPicture } from '../services/loginPictureService'
import { Group, SettingsField } from './SettingsControls'

const TABS = ['plumbing', 'holdings']
const MODES = [['artwork', 'Drawn artwork'], ['picture', 'My own picture'], ['none', 'No picture']]
const STYLES = [['cutout', 'Cut-out'], ['cover', 'Full photo']]

// The login page in miniature: a 1280 x 720 screen scaled to fit.
function Preview({ division, config }) {
  const holdings = division === 'holdings'
  return (
    <div className="relative w-full max-w-[480px] overflow-hidden rounded-lg border border-gray-300" style={{ aspectRatio: '16 / 9', containerType: 'inline-size' }}>
      <div className="absolute left-0 top-0 origin-top-left" style={{ width: 1280, height: 720, transform: 'scale(calc(100cqw / 1280px))', background: holdings ? '#0b0f14' : '#f3f4f6' }}>
        <LoginScene division={division} config={config} />
        <div className="absolute rounded-2xl" style={{ left: 448, top: 110, width: 384, height: 500, background: '#ffffff', boxShadow: '0 10px 30px rgba(0,0,0,0.3)', padding: 32 }}>
          <div style={{ height: 48, width: 48, borderRadius: 10, background: holdings ? '#14a3e6' : '#CC2525' }} />
          <div style={{ color: '#111827', fontSize: 24, fontWeight: 700, margin: '36px 0 24px' }}>Welcome back</div>
          {[0, 1].map(i => <div key={i} style={{ height: 42, border: '1px solid #d1d5db', borderRadius: 8, marginBottom: 32 }} />)}
          <div style={{ height: 42, borderRadius: 8, background: holdings ? '#000000' : '#dc2626' }} />
        </div>
      </div>
    </div>
  )
}

export default function LoginScreenPanel({ draft, onChange, readOnly }) {
  const store = useSettingsState()
  const companyId = store.profile?.company_id
  const [pictures, setPictures] = useState([])
  const [busy, setBusy] = useState(null)      // division uploading, or path deleting
  const [error, setError] = useState(null)
  const [confirming, setConfirming] = useState(null)
  const inputs = useRef({})

  useEffect(() => {
    if (readOnly || !companyId) return undefined
    let live = true
    listLoginPictures(companyId)
      .then(list => { if (live) setPictures(list) })
      .catch(err => { if (live) setError(err.message || 'Could not load the pictures.') })
    return () => { live = false }
  }, [companyId, readOnly])

  function pick(division, path) {
    onChange(`loginScreen.${division}.image`, path)
    onChange(`loginScreen.${division}.mode`, 'picture')
  }

  async function upload(division, file) {
    if (!file) return
    setBusy(division)
    setError(null)
    try {
      const { path, cutout } = await uploadLoginPicture(companyId, file)
      setPictures(list => [path, ...list])
      pick(division, path)
      onChange(`loginScreen.${division}.style`, cutout ? 'cutout' : 'cover')
    } catch (err) {
      setError(err.message || 'The picture could not be uploaded.')
    } finally {
      setBusy(null)
    }
  }

  // Used by the live login page or by the form as it stands now.
  const inUse = path => TABS.some(d => draft.loginScreen[d].image === path || store.settings.loginScreen[d].image === path)

  async function remove(path) {
    if (confirming !== path) { setConfirming(path); return }
    setConfirming(null)
    setBusy(path)
    setError(null)
    try {
      await deleteLoginPicture(path)
      setPictures(list => list.filter(p => p !== path))
    } catch (err) {
      setError(err.message || 'The picture could not be deleted.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-5">
      {error && <div className="rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">{error}</div>}

      {TABS.map(division => {
        const base = `loginScreen.${division}`
        const config = draft.loginScreen[division]
        const field = props => (
          <SettingsField field={{ ...props, key: `${base}.${props.key}` }} draft={draft} onChange={onChange} readOnly={readOnly} />
        )
        return (
          <Group key={division} title={`${DIVISIONS[division].short} tab`}>
            <div className="px-5 py-4">
              <Preview division={division} config={config} />
              <p className="mt-2 text-xs text-gray-500">How it looks on a computer. Phones show the picture as a strip above the login box.</p>
            </div>
            {field({ key: 'mode', label: 'Show', type: 'select', options: MODES })}
            {config.mode === 'picture' && (
              <>
                <div className="px-5 py-4 border-t border-gray-100 space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <input ref={el => { inputs.current[division] = el }} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                      aria-label={`Upload a picture for ${DIVISIONS[division].short}`}
                      onChange={e => { upload(division, e.target.files?.[0]); e.target.value = '' }} />
                    <button type="button" disabled={readOnly || !!busy} onClick={() => inputs.current[division]?.click()}
                      className="inline-flex items-center gap-1.5 bg-blue-600 text-white px-3 py-2 rounded-md text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
                      <Upload size={15} /> {busy === division ? 'Uploading…' : 'Upload a picture'}
                    </button>
                    <span className="text-xs text-gray-500">JPG, PNG or WebP. Anyone who opens the login page can see it.</span>
                  </div>
                  {!config.image && <p className="text-sm text-amber-700">No picture chosen yet, so the drawn artwork shows.</p>}
                  {pictures.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {pictures.map(path => {
                        const on = config.image === path
                        return (
                          <div key={path} className="w-24">
                            <button type="button" disabled={readOnly} onClick={() => pick(division, path)} aria-pressed={on} aria-label="Use this picture"
                              className={`relative block h-24 w-24 overflow-hidden rounded-lg border-2 bg-gray-100 ${on ? 'border-blue-600' : 'border-gray-200 hover:border-gray-400'}`}>
                              <img src={loginPictureUrl(path)} alt="" loading="lazy" className="h-full w-full object-contain" />
                              {on && <span className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-blue-600 text-white"><Check size={10} strokeWidth={3} /></span>}
                            </button>
                            {!readOnly && !inUse(path) && (
                              <button type="button" disabled={!!busy} onClick={() => remove(path)}
                                className="mt-1 inline-flex items-center gap-1 text-xs text-red-600 hover:underline disabled:opacity-50">
                                <Trash2 size={12} /> {busy === path ? 'Deleting…' : confirming === path ? 'Sure? Delete' : 'Delete'}
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
                {field({ key: 'style', label: 'Picture style', type: 'select', options: STYLES, help: 'Cut-out: a person or vehicle with the background removed. Full photo: a normal photo that fills the right side.' })}
              </>
            )}
            {config.mode !== 'none' && field({ key: 'color', label: 'Background colour', type: 'color', help: `The block behind the login box. Standard: ${DEFAULT_SETTINGS.loginScreen[division].color}` })}
          </Group>
        )
      })}
    </div>
  )
}
