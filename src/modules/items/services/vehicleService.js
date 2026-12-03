import { supabase } from '../../../lib/supabase'
import { notifyUser } from '../../../shared/services/notificationService'
import { formatCheckDate } from '../vehicleChecklist'

// Vehicles are `assets` rows with asset_group = 'vehicle'. They never get a
// holder or a checked-out status, so no tool screen ever lists them.
const VEHICLE_SELECT = 'id, name, registration, vehicle_code, driver_id, active, created_at, driver:driver_id(id, full_name)'
// The list columns of a check — the signatures are left out (they're images).
const CHECK_LIST_SELECT = 'id, vehicle_id, check_date, issues_count, odometer_km, driver_id, driver_name, checked_by_name, admin_signed_at, driver_signed_at, driver_signed_where, vehicle_registration, vehicle_code, created_at'

// Every vehicle, with its latest check attached as `lastCheck`.
export async function fetchVehicles({ activeOnly = true } = {}) {
  let query = supabase.from('assets').select(VEHICLE_SELECT).eq('asset_group', 'vehicle').order('registration')
  if (activeOnly) query = query.eq('active', true)
  const { data, error } = await query
  if (error) throw error
  const vehicles = data || []
  if (vehicles.length === 0) return []

  const { data: checks, error: checkErr } = await supabase
    .from('vehicle_checks')
    .select(CHECK_LIST_SELECT)
    .in('vehicle_id', vehicles.map(v => v.id))
    .order('check_date', { ascending: false })
    .order('created_at', { ascending: false })
  if (checkErr) throw checkErr

  const latest = {}
  const unsigned = {}
  for (const c of checks || []) {
    if (!latest[c.vehicle_id]) latest[c.vehicle_id] = c
    if (!c.driver_signed_at && c.driver_id) unsigned[c.vehicle_id] = (unsigned[c.vehicle_id] || 0) + 1
  }
  return vehicles.map(v => ({ ...v, lastCheck: latest[v.id] || null, unsignedCount: unsigned[v.id] || 0 }))
}

export async function fetchVehicle(id) {
  const { data, error } = await supabase.from('assets').select(VEHICLE_SELECT).eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Vehicle not found.')
  return data
}

function cleanVehicle(v) {
  const registration = (v.registration || '').trim().toUpperCase()
  if (!registration) throw new Error('Enter the registration number.')
  return {
    name: (v.name || '').trim() || registration,
    registration,
    vehicle_code: (v.vehicle_code || '').trim() || null,
    driver_id: v.driver_id || null,
  }
}

export async function createVehicle(v) {
  const { data, error } = await supabase
    .from('assets')
    .insert([{ ...cleanVehicle(v), asset_group: 'vehicle', item_kind: 'tool', status: 'warehouse' }])
    .select(VEHICLE_SELECT)
    .maybeSingle()
  if (error) throw error
  return data
}

export async function updateVehicle(id, v) {
  const { data, error } = await supabase.from('assets').update(cleanVehicle(v)).eq('id', id).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('Update failed — no rows were changed. Check your permissions.')
}

// Soft-delete, like every other asset: its checks stay as history.
export async function setVehicleActive(id, active) {
  const { data, error } = await supabase.from('assets').update({ active }).eq('id', id).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('Update failed — no rows were changed. Check your permissions.')
}

// Anyone with a log-in can be a driver.
export async function fetchDrivers() {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, role')
    .eq('is_active', true)
    .not('auth_user_id', 'is', null)
    .order('full_name')
  if (error) throw error
  return data || []
}

// ── Checks ──────────────────────────────────────────────────────

export async function fetchVehicleChecks(vehicleId) {
  const { data, error } = await supabase
    .from('vehicle_checks')
    .select(CHECK_LIST_SELECT)
    .eq('vehicle_id', vehicleId)
    .order('check_date', { ascending: false })
    .order('created_at', { ascending: false })
  if (error) throw error
  return data || []
}

export async function fetchVehicleCheck(id) {
  const { data, error } = await supabase.from('vehicle_checks').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Check not found.')
  return data
}

export async function createVehicleCheck({ vehicle, checkDate, items, driverId, adminSignature, driverSignature }) {
  const odometer = items.find(i => i.key === 'odometer')?.value
  const { data, error } = await supabase
    .from('vehicle_checks')
    .insert([{
      vehicle_id: vehicle.id,
      check_date: checkDate,
      items,
      odometer_km: odometer != null ? Math.round(odometer) : null,
      driver_id: driverId || null,
      admin_signature: adminSignature,
      driver_signature: driverSignature || null,
    }])
    .select(CHECK_LIST_SELECT)
    .maybeSingle()
  if (error) throw error

  // The driver wasn't there to sign — ask them to sign on their phone.
  if (driverId && !driverSignature) {
    await notifyUser(driverId, {
      title: 'Vehicle check to sign',
      body: `${vehicle.registration} was checked on ${formatCheckDate(checkDate)}${data?.issues_count ? ` (${data.issues_count} issue${data.issues_count === 1 ? '' : 's'})` : ''}. Please look it over and sign.`,
      link: '/profile/vehicle',
    }).catch(() => {})
  }
  return data
}

export async function signVehicleCheck(checkId, signature) {
  const { error } = await supabase.rpc('sign_vehicle_check', { p_check_id: checkId, p_signature: signature })
  if (error) throw error
}

export async function deleteVehicleCheck(checkId) {
  const { data, error } = await supabase.from('vehicle_checks').delete().eq('id', checkId).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('This check can no longer be deleted — the driver has signed it.')
}

// ── The driver's own view ───────────────────────────────────────

export async function fetchMyVehicleData(profileId) {
  const [vehiclesRes, checksRes] = await Promise.all([
    supabase.from('assets').select(VEHICLE_SELECT).eq('asset_group', 'vehicle').eq('active', true).eq('driver_id', profileId).order('registration'),
    supabase.from('vehicle_checks').select(CHECK_LIST_SELECT).eq('driver_id', profileId)
      .order('check_date', { ascending: false }).order('created_at', { ascending: false }),
  ])
  if (vehiclesRes.error) throw vehiclesRes.error
  if (checksRes.error) throw checksRes.error
  return { vehicles: vehiclesRes.data || [], checks: checksRes.data || [] }
}
