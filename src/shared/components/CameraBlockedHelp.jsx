import { useEffect, useRef } from 'react'
import { Capacitor } from '@capacitor/core'
import { Settings, RotateCcw } from 'lucide-react'
import { isNativeApp, openAppSettings } from '../services/nativePermissions'

const LATEST_APP_URL = 'https://github.com/Gemini-26/Savvy-Works/releases/latest'

// Shown wherever a camera step finds the camera blocked.
//
// Inside the Android app, Capacitor shows Android's own "Allow Savvy Works to
// take pictures?" prompt every time the camera is opened — until the person
// has refused it twice, after which Android stops asking and only the phone's
// Settings page can turn it back on. So this offers a button straight to the
// app's page in Settings, and tries the camera again as soon as they return.
//
// A copy of the app from before 29 Oct 2026 (v1.0.6 and older) never asked
// Android for the camera at all, so its Settings page has no Camera option;
// those phones need the latest app instead.
export default function CameraBlockedHelp({ onRetry, compact = false }) {
  const nativeApp = isNativeApp()
  const wentToSettings = useRef(false)
  const retryRef = useRef(onRetry)

  useEffect(() => {
    retryRef.current = onRetry
  })

  // Coming back from the Settings app: try the camera again by itself.
  useEffect(() => {
    if (!nativeApp) return undefined
    function onVisible() {
      if (document.visibilityState === 'visible' && wentToSettings.current) {
        wentToSettings.current = false
        retryRef.current?.()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [nativeApp])

  async function openSettings() {
    wentToSettings.current = true
    await openAppSettings()
  }

  // Builds with the push plugin (v1.0.8+) are known to include the camera
  // permission; for older ones we can't tell v1.0.7 (has it) from v1.0.6 (does not).
  const maybeOldApp = nativeApp && !Capacitor.isPluginAvailable('PushNotifications')

  return (
    <div className={`bg-amber-50 border border-amber-200 text-amber-900 rounded-lg ${compact ? 'p-3' : 'p-4'} space-y-3 text-left`}>
      <p className="text-sm font-semibold">The camera is blocked for Savvy Works</p>
      {nativeApp ? (
        <>
          <ol className="text-sm list-decimal pl-5 space-y-0.5">
            <li>Tap <b>Open phone settings</b> below.</li>
            <li>Tap <b>Permissions</b>, then <b>Camera</b>.</li>
            <li>Choose <b>Allow only while using the app</b>.</li>
            <li>Come back here. The camera starts again by itself.</li>
          </ol>
          <button
            type="button"
            onClick={openSettings}
            className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white text-sm font-semibold py-2.5 rounded-lg"
          >
            <Settings size={16} /> Open phone settings
          </button>
          {maybeOldApp && (
            <p className="text-xs">
              No <b>Camera</b> in the list? This copy of the app is too old to use the camera.{' '}
              <a href={LATEST_APP_URL} target="_blank" rel="noreferrer" className="underline font-semibold">Install the latest app</a>
              {' '}(install it over this one), then try again.
            </p>
          )}
        </>
      ) : (
        <p className="text-sm">
          Tap the lock or camera icon next to the web address, set <b>Camera</b> to <b>Allow</b>, then try again.
        </p>
      )}
      <button
        type="button"
        onClick={() => onRetry?.()}
        className="w-full flex items-center justify-center gap-2 border border-amber-300 bg-white text-gray-700 text-sm font-semibold py-2 rounded-lg"
      >
        <RotateCcw size={15} /> Try the camera again
      </button>
    </div>
  )
}
