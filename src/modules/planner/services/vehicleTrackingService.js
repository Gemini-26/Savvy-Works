import { supabase } from '../../../lib/supabase'

// Positions come from the `cartrack` edge function, which holds the password.
// `code: 'login_refused'` on the error means asking again won't help.
export async function fetchVehiclePositions() {
  const { data, error } = await supabase.functions.invoke('cartrack', { body: {} })
  if (error) {
    const body = await error.context?.json?.().catch(() => null)
    const err = new Error(body?.error || 'Vehicle tracking did not answer. Check your internet connection and try again.')
    throw Object.assign(err, { code: body?.code })
  }
  return data
}
