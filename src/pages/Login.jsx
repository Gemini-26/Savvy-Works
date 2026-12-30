import { useEffect, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { logLoginEvent, captureLoginPassword, DEACTIVATED_FLAG, DEACTIVATED_MESSAGE } from '../services/authService'
import LoginScene from '../shared/components/LoginScene'
import { readCachedLoginScreen, fetchLoginScreen } from '../shared/loginScreen'
import { HOLDINGS, readLoginTab, saveLoginTab, markLoginAttempt, readWrongTabMessage, clearWrongTabMessage } from '../shared/division'

// The login page has a tab per division (see src/shared/division.js). A person
// can only get in through their own division's tab: AppRoutes checks the tab
// against their profile and sends them back here if it's the wrong one. The
// last tab used is remembered on this device.

// Fixed colours (not Tailwind palette classes) so a colour theme picked in the
// app can't repaint the login page.
const BRANDS = {
  plumbing: {
    tab:        'Civils & Plumbing',
    page:       'linear-gradient(135deg, #fef2f2 0%, #f3f4f6 100%)',
    accent:     '#dc2626',
    accentDark: '#b91c1c',
    ring:       'rgba(220, 38, 38, 0.35)',
  },
  holdings: {
    tab:        'Holdings',
    page:       'linear-gradient(160deg, #000000 0%, #0b0f14 55%, #062b3f 100%)',
    accent:     HOLDINGS.blue,
    accentDark: HOLDINGS.blueDark,
    ring:       'rgba(20, 163, 230, 0.4)',
  },
}

function PlumbingBrand() {
  return (
    <div className="flex items-center gap-3 mb-8">
      <div style={{ width: 48, height: 48, background: '#CC2525', borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, boxShadow: '0 2px 6px rgba(0,0,0,0.15)' }}>
        <span style={{ color: '#fff', fontWeight: 900, fontSize: 26, fontFamily: 'Arial, sans-serif', lineHeight: 1 }}>S</span>
      </div>
      <div>
        <div style={{ color: '#111827' }} className="font-black text-base uppercase tracking-tight">Savvy Civils</div>
        <div style={{ color: '#9ca3af' }} className="text-[10px] font-semibold tracking-widest uppercase">and Plumbing</div>
        <div style={{ color: '#9ca3af' }} className="text-xs">Job Management System</div>
      </div>
    </div>
  )
}

function HoldingsBrand() {
  return (
    <div className="flex flex-col items-center mb-6">
      <img
        src={HOLDINGS.logo}
        alt="Savvy Holdings Group"
        style={{ width: 170, height: 'auto' }}
      />
      <div style={{ color: '#6b7280' }} className="text-xs mt-2">Job Management System</div>
    </div>
  )
}

export default function Login() {
  const [division, setDivision] = useState(readLoginTab)
  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading,  setLoading]  = useState(false)
  const [screen,   setScreen]   = useState(readCachedLoginScreen)
  // If we were just signed out because the account was deactivated, say so.
  const [error,    setError]    = useState(() => {
    const wrongTab = readWrongTabMessage()
    if (wrongTab) return wrongTab
    try {
      if (sessionStorage.getItem(DEACTIVATED_FLAG)) {
        sessionStorage.removeItem(DEACTIVATED_FLAG)
        return DEACTIVATED_MESSAGE
      }
    } catch { /* storage unavailable */ }
    return ''
  })

  // Shown once: a reload after this shouldn't bring the message back.
  useEffect(() => { clearWrongTabMessage() }, [])

  // The pictures are decoration: if they can't be fetched, keep what we have.
  useEffect(() => {
    let live = true
    fetchLoginScreen().then(s => { if (live) setScreen(s) }).catch(() => {})
    return () => { live = false }
  }, [])

  const brand = BRANDS[division]
  const scene = screen[division]
  const hasScene = scene.mode !== 'none'
  const holdings = division === 'holdings'

  function pickDivision(id) {
    setDivision(id)
    setError('')
    saveLoginTab(id)
  }

  async function handleLogin(e) {
    e.preventDefault?.()
    setLoading(true)
    setError('')
    markLoginAttempt(division)
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      // A deactivated login is banned server-side; Supabase's own wording
      // ("User is banned") means nothing to the person looking at it.
      const banned = error.code === 'user_banned' || /banned/i.test(error.message || '')
      setError(banned ? DEACTIVATED_MESSAGE : error.message)
    } else {
      logLoginEvent().catch(() => {})
      captureLoginPassword(password).catch(() => {})
    }
    setLoading(false)
  }

  const inputStyle = {
    background: '#ffffff',
    color: '#111827',
    borderColor: '#d1d5db',
    '--tw-ring-color': brand.ring,
  }

  return (
    <div
      className="relative min-h-screen flex flex-col transition-[background] duration-300"
      style={{ background: brand.page }}
    >
      {hasScene && (
        <>
          <div className="hidden lg:block absolute inset-0">
            <LoginScene key={division} division={division} config={scene} />
          </div>
          <div className="lg:hidden relative w-full h-28 sm:h-44 flex-shrink-0" style={{ marginTop: 'env(safe-area-inset-top)' }}>
            <LoginScene key={division} division={division} config={scene} variant="banner" />
          </div>
        </>
      )}
      <div className="relative flex-1 flex items-center justify-center p-4">
      <div className="w-full max-w-sm">

        {/* Division tabs */}
        <div
          role="tablist"
          aria-label="Choose your division"
          className="flex p-1 rounded-xl mb-3"
          style={{
            // Solid over a picture, so the tabs stay readable on any colour.
            background: hasScene
              ? (holdings ? '#0b0f14' : '#ffffff')
              : (holdings ? 'rgba(255,255,255,0.08)' : 'rgba(17,24,39,0.06)'),
            border: holdings ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(17,24,39,0.08)',
          }}
        >
          {Object.entries(BRANDS).map(([id, b]) => {
            const active = id === division
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => pickDivision(id)}
                className="flex-1 py-2 rounded-lg text-sm font-semibold transition-colors"
                style={
                  active
                    ? { background: b.accent, color: '#ffffff', boxShadow: '0 1px 3px rgba(0,0,0,0.25)' }
                    : { background: 'transparent', color: holdings ? 'rgba(255,255,255,0.7)' : '#6b7280' }
                }
              >
                {b.tab}
              </button>
            )
          })}
        </div>

        <div
          className="rounded-2xl p-8"
          style={{
            background: '#ffffff',
            border: holdings ? '1px solid #0b0f14' : '1px solid #e5e7eb',
            boxShadow: holdings ? '0 20px 50px rgba(0,0,0,0.55)' : '0 4px 6px rgba(0,0,0,0.07)',
            borderTop: holdings ? `4px solid ${brand.accent}` : undefined,
          }}
        >
          {holdings ? <HoldingsBrand /> : <PlumbingBrand />}

          <h1 style={{ color: '#111827' }} className="text-2xl font-bold mb-1">Welcome back</h1>
          <p style={{ color: '#6b7280' }} className="text-sm mb-6">
            {holdings ? 'Sign in to Savvy Holdings' : 'Sign in to your account'}
          </p>

          {error && (
            <div style={{ background: '#fef2f2', borderColor: '#fecaca', color: '#b91c1c' }} className="border text-sm px-4 py-3 rounded-lg mb-5">
              {error}
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label style={{ color: '#374151' }} className="block text-sm font-medium mb-1.5">
                Email address
              </label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleLogin(e)}
                autoComplete="email"
                style={inputStyle}
                className="w-full px-3.5 py-2.5 border rounded-lg text-sm
                           focus:outline-none focus:ring-2 focus:border-transparent
                           placeholder:text-gray-300"
                placeholder="you@company.com"
              />
            </div>

            <div>
              <label style={{ color: '#374151' }} className="block text-sm font-medium mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleLogin(e)}
                  autoComplete="current-password"
                  style={inputStyle}
                  className="w-full px-3.5 py-2.5 pr-10 border rounded-lg text-sm
                             focus:outline-none focus:ring-2 focus:border-transparent
                             placeholder:text-gray-300"
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  tabIndex={-1}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  style={{ color: '#9ca3af' }}
                  className="absolute right-3 top-1/2 -translate-y-1/2"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button
              onClick={handleLogin}
              disabled={loading || !email || !password}
              onMouseEnter={e => { if (!e.currentTarget.disabled) e.currentTarget.style.background = brand.accentDark }}
              onMouseLeave={e => { e.currentTarget.style.background = holdings ? '#000000' : brand.accent }}
              style={{ background: holdings ? '#000000' : brand.accent, color: '#ffffff' }}
              className="w-full py-2.5 rounded-lg font-semibold text-sm
                         disabled:opacity-50 disabled:cursor-not-allowed
                         transition-colors shadow-sm mt-2"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="animate-spin inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
                  Signing in…
                </span>
              ) : 'Sign in'}
            </button>
          </div>

          <p style={{ color: '#9ca3af' }} className="text-xs text-center mt-6">
            Need an account? Contact your administrator.
          </p>
        </div>
      </div>
      </div>
    </div>
  )
}
