import { Link, useLocation } from 'react-router-dom'
import { ShieldOff } from 'lucide-react'
import { canOpenPath } from '../access'
import { useSettingsState } from '../settingsStore'

// Shows the page only if General Settings › Page Access lets this person open
// it. Waits for the settings to load so a hidden page never flashes up.
export default function PageGuard({ children }) {
  const { pathname } = useLocation()
  const { settings, profile, loaded } = useSettingsState()

  if (!loaded) {
    return (
      <div className="flex justify-center py-16">
        <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-blue-600" />
      </div>
    )
  }

  if (canOpenPath(settings, profile, pathname)) return children

  return (
    <div className="flex flex-col items-center justify-center text-center py-20 px-4">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-100 text-gray-400 mb-4">
        <ShieldOff size={26} />
      </span>
      <h1 className="text-lg font-bold text-gray-800">No access</h1>
      <p className="text-sm text-gray-500 mt-1 max-w-sm">
        This page has been switched off for you. Ask an admin if you need it.
      </p>
      <Link to="/" className="mt-5 text-sm font-semibold text-blue-700 hover:underline">Back to the dashboard</Link>
    </div>
  )
}
