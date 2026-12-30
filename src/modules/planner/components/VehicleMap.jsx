import { useEffect, useRef } from 'react'
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { STATES, lastSeen, timeAgo } from '../vehicleTracking'

const DEFAULT_CENTER = [-26.2041, 28.0473] // Johannesburg

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

// A coloured dot with the registration under it; a driving vehicle's dot
// carries an arrow pointing the way it is heading.
function vehicleIcon(row, selected) {
  const { color } = STATES[row.state]
  const arrow = row.state === 'driving' && row.position.bearing != null
    ? `<svg viewBox="0 0 24 24" width="14" height="14" style="transform:rotate(${Number(row.position.bearing)}deg)"><path d="M12 3l7 17-7-4-7 4z" fill="white"/></svg>`
    : ''
  return L.divIcon({
    className: '',
    html: `<div style="display:flex;flex-direction:column;align-items:center;width:110px">
      <div style="width:24px;height:24px;border-radius:9999px;background:${color};border:3px solid ${selected ? '#111827' : 'white'};box-shadow:0 1px 4px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;box-sizing:border-box">${arrow}</div>
      <div style="margin-top:2px;padding:0 5px;border-radius:4px;background:#111827;color:#fff;font:600 10px/16px system-ui,sans-serif;white-space:nowrap">${escapeHtml(row.registration)}</div>
    </div>`,
    iconSize: [110, 44],
    iconAnchor: [55, 12],
    popupAnchor: [0, -10],
  })
}

// Shows every vehicle once, when the first positions arrive. After that the
// map only moves when someone picks a vehicle, so it never jumps under them.
function MoveMap({ rows, selected, markers }) {
  const map = useMap()
  const fitted = useRef(false)

  useEffect(() => {
    if (fitted.current || rows.length === 0) return
    fitted.current = true
    map.fitBounds(rows.map(r => [r.position.lat, r.position.lng]), { padding: [50, 50], maxZoom: 15 })
  }, [rows, map])

  const picked = selected?.key
  const pickedAt = selected?.at
  useEffect(() => {
    const row = picked && rows.find(r => r.key === picked)
    if (!row) return
    map.setView([row.position.lat, row.position.lng], Math.max(map.getZoom(), 15))
    markers.current[picked]?.openPopup()
    // Only when a vehicle is picked, not each time its position updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, pickedAt])

  return null
}

export default function VehicleMap({ rows, selected, onSelect }) {
  const markers = useRef({})
  return (
    <div className="h-[380px] lg:h-[600px] relative z-0">
      <MapContainer center={DEFAULT_CENTER} zoom={9} style={{ height: '100%', width: '100%' }}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {rows.map(row => (
          <Marker
            key={row.key}
            ref={m => { if (m) markers.current[row.key] = m; else delete markers.current[row.key] }}
            position={[row.position.lat, row.position.lng]}
            icon={vehicleIcon(row, selected?.key === row.key)}
            zIndexOffset={selected?.key === row.key ? 1000 : 0}
            eventHandlers={{ click: () => onSelect(row.key) }}
          >
            <Popup>
              <strong>{row.registration}</strong>{row.name ? ` · ${row.name}` : ''}<br />
              {STATES[row.state].label}{row.state === 'driving' ? `, ${row.position.speed} km/h` : ''}<br />
              {row.driver && <>Driver: {row.driver}<br /></>}
              {row.position.address && <>{row.position.address}<br /></>}
              Last signal {timeAgo(lastSeen(row.position))}<br />
              <a href={`https://www.google.com/maps/search/?api=1&query=${row.position.lat},${row.position.lng}`} target="_blank" rel="noreferrer">Open in Google Maps</a>
            </Popup>
          </Marker>
        ))}
        <MoveMap rows={rows} selected={selected} markers={markers} />
      </MapContainer>
    </div>
  )
}
