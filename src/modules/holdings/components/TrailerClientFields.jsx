import { useEffect, useRef, useState } from 'react'
import { clientForLabel, clientNameFromLabel } from '../fleet'
import { Field, inputCls } from './ui'

// "Trailer name" + "Client" for the trailer forms. Typing the trailer name
// fills in the client by the team's rule (name without its number; the part
// after a "/" is the client), and offers to add the client when it is new.
// Once someone picks a client by hand, the name no longer changes it.
//
// value: { label, client_id, new_client_name }; client_id 'new' = add
// new_client_name when saving (see resolveClientChoice in fleetService).
export default function TrailerClientFields({ clients, value, onChange, labelHint, autoFill = true }) {
  const [picked, setPicked] = useState(false)

  function fromLabel(label) {
    const m = clientForLabel(label, clients)
    if (m.kind === 'existing') return { client_id: m.client.id, new_client_name: '' }
    if (m.kind === 'new') return { client_id: 'new', new_client_name: m.name }
    return { client_id: '', new_client_name: '' }
  }

  // An unlinked trailer that already has a name: suggest its client once the
  // client list has loaded.
  const suggested = useRef(false)
  useEffect(() => {
    if (!autoFill || suggested.current || !clients.length) return
    suggested.current = true
    if (!value.client_id && value.label?.trim()) onChange(fromLabel(value.label))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clients])

  // Only a change to the client part of the name changes the client, so
  // fixing "SPUR 5" to "SPUR 6" keeps whatever client the trailer has.
  function typeLabel(label) {
    const clientPartChanged = clientNameFromLabel(label) !== clientNameFromLabel(value.label)
    onChange(autoFill && !picked && clientPartChanged ? { label, ...fromLabel(label) } : { label })
  }

  function pickClient(id) {
    setPicked(true)
    const client = clients.find(c => c.id === id)
    onChange({
      client_id: id,
      new_client_name: id === 'new' ? (value.new_client_name || value.label || '').toUpperCase() : '',
      // A trailer with no name yet takes the client's name.
      ...(client && !value.label?.trim() ? { label: client.name } : {}),
    })
  }

  const match = clientForLabel(value.label, clients)
  let hint = 'The client is filled in from the trailer name.'
  if (picked) hint = 'Chosen by hand.'
  else if (match.kind === 'unsure' && !value.client_id) hint = `More than one client fits "${match.name}". Pick the right one.`
  else if (value.client_id === 'new') hint = 'New client: it is added when you save.'
  else if (match.kind === 'existing' && value.client_id === match.client.id) hint = `Filled in from the trailer name ("${match.name}").`
  else if (value.client_id) hint = 'The client this trailer is linked to. Change it here if it is wrong.'

  const options = match.kind === 'unsure' && !picked
    ? [...match.options, ...clients.filter(c => !match.options.includes(c))]
    : clients

  return (
    <>
      <Field label="Trailer name" hint={labelHint || 'As the drivers call it, e.g. "CLIENT NAME 1". The client is the name without its number.'}>
        <input
          value={value.label || ''}
          onChange={e => typeLabel(e.target.value)}
          className={inputCls}
          placeholder="Client name and number"
        />
      </Field>
      <Field label="Client" hint={hint}>
        <select value={value.client_id || ''} onChange={e => pickClient(e.target.value)} className={inputCls}>
          <option value="">— Not linked to a client —</option>
          {options.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          <option value="new">+ New client…</option>
        </select>
      </Field>
      {value.client_id === 'new' && (
        <Field label="New client's name">
          <input
            value={value.new_client_name || ''}
            onChange={e => { setPicked(true); onChange({ new_client_name: e.target.value }) }}
            className={inputCls}
            placeholder="e.g. SPUR"
          />
        </Field>
      )}
    </>
  )
}
