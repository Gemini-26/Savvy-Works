import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'

// Type-to-search customer picker. Replaces the old <select> fed by
// useCustomers(), which only ever loaded the first 500 customers — with the
// eWorks import (11 000+) most customers could not be picked.
//
// Searches as you type (name, contact, email, phone, address; every word
// must match somewhere) and shows the email and address under each name,
// because eWorks has many customers called just "George" or "Michelle".
//
//   <CustomerPicker value={id} onChange={id => …} required />
//   <CustomerPicker value={id} onChange={…} emptyLabel="— None —" />
//   <CustomerName id={id} />   read-only name for a customer id

const MAX_RESULTS = 30
const COLUMNS = 'id, customer_name, contact_name, email, telephone, mobile, address'

// PostgREST filter syntax uses , ( ) and * — keep them out of the search.
const words = text => text.replace(/[,()*%\\:"]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 5)

async function searchCustomers(text) {
  let query = supabase.from('customers').select(COLUMNS)
    .eq('status', 'active').order('customer_name').limit(MAX_RESULTS)
  for (const w of words(text)) {
    const terms = ['customer_name', 'contact_name', 'email', 'address'].map(c => `${c}.ilike.*${w}*`)
    // Phones are stored "+27-821234567", so "082 123" should match "82123".
    const digits = w.replace(/\D/g, '').replace(/^0+/, '')
    if (digits.length >= 3 && /^[\d+-]+$/.test(w)) terms.push(`telephone.ilike.*${digits}*`, `mobile.ilike.*${digits}*`)
    query = query.or(terms.join(','))
  }
  const { data, error } = await query
  if (error) throw error
  return data || []
}

// The name for an id, cached so pages don't fetch it twice.
const nameCache = new Map()
async function customerById(id) {
  if (nameCache.has(id)) return nameCache.get(id)
  const { data } = await supabase.from('customers').select(COLUMNS).eq('id', id).maybeSingle()
  if (data) nameCache.set(id, data)
  return data
}

function useCustomer(id) {
  // { id, data } of the last lookup; a different id shows the cache (or
  // nothing) until its own lookup comes back.
  const [loaded, setLoaded] = useState(null)
  useEffect(() => {
    if (!id) return
    let stale = false
    customerById(id).then(data => { if (!stale) setLoaded({ id, data }) })
    return () => { stale = true }
  }, [id])
  if (!id) return null
  return loaded?.id === id ? loaded.data : (nameCache.get(id) || null)
}

export function CustomerName({ id, fallback = '—' }) {
  const customer = useCustomer(id)
  return <>{customer?.customer_name || fallback}</>
}

const baseCls = 'w-full px-3 py-2 text-sm rounded border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'

export default function CustomerPicker({ value, onChange, required = false, emptyLabel = null, placeholder = 'Search customers…', className = baseCls }) {
  const selected = useCustomer(value || null)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [active, setActive] = useState(0)
  const boxRef = useRef(null)
  const inputRef = useRef(null)

  // Search shortly after typing stops; an older reply never wins.
  useEffect(() => {
    if (!open) return
    let stale = false
    const t = setTimeout(() => {
      searchCustomers(text)
        .then(rows => { if (!stale) { setResults(rows); setActive(0); setError(null) } })
        .catch(err => { if (!stale) setError(err.message || 'Search failed') })
        .finally(() => { if (!stale) setLoading(false) })
    }, 250)
    return () => { stale = true; clearTimeout(t) }
  }, [text, open])

  useEffect(() => {
    if (!open) return
    const close = e => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const options = emptyLabel ? [{ id: '', customer_name: emptyLabel, empty: true }, ...results] : results

  function openSearch(newText = text) {
    setText(newText)
    setOpen(true)
    setLoading(true)
  }

  function pick(c) {
    if (c.id) nameCache.set(c.id, c)
    onChange(c.id || '')
    setOpen(false)
    setText('')
  }

  function onKeyDown(e) {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) { e.preventDefault(); openSearch(); return }
    if (!open) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, options.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); if (options[active]) pick(options[active]) }
    else if (e.key === 'Escape') { setOpen(false); setText('') }
  }

  const shown = open ? text : (selected?.customer_name || (value ? 'Loading…' : ''))

  return (
    <div ref={boxRef} className="relative flex-1 min-w-0">
      <input
        ref={inputRef}
        value={shown}
        placeholder={value ? '' : (emptyLabel && !required ? emptyLabel : placeholder)}
        onFocus={() => { if (!open) openSearch() }}
        onClick={() => { if (!open) openSearch() }}
        onChange={e => openSearch(e.target.value)}
        onKeyDown={onKeyDown}
        className={className}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
      />
      {/* Keeps the browser's "please fill in this field" check working. */}
      {required && (
        <input tabIndex={-1} aria-hidden="true" required value={value || ''} onChange={() => {}}
          onFocus={() => inputRef.current?.focus()}
          className="absolute inset-x-0 bottom-0 h-px opacity-0 pointer-events-none" />
      )}
      {open && (
        <div className="absolute z-30 mt-1 w-full max-h-72 overflow-y-auto rounded border border-gray-200 bg-white shadow-lg text-sm">
          {options.map((c, i) => (
            <button type="button" key={c.id || 'none'}
              onMouseDown={e => e.preventDefault()}
              onClick={() => pick(c)}
              onMouseEnter={() => setActive(i)}
              className={`block w-full text-left px-3 py-1.5 ${i === active ? 'bg-blue-50' : ''} ${c.id === value ? 'font-semibold' : ''}`}>
              <span className={c.empty ? 'text-gray-500' : 'text-gray-800'}>{c.customer_name}</span>
              {!c.empty && (c.email || c.address || c.contact_name) && (
                <span className="block text-xs text-gray-500 truncate">
                  {[c.contact_name !== c.customer_name && c.contact_name, c.email, c.address].filter(Boolean).join(' · ')}
                </span>
              )}
            </button>
          ))}
          {loading && <p className="px-3 py-2 text-xs text-gray-400">Searching…</p>}
          {!loading && error && <p className="px-3 py-2 text-xs text-red-600">{error}</p>}
          {!loading && !error && results.length === 0 && (
            <p className="px-3 py-2 text-xs text-gray-500">{text ? 'No customer matches that.' : 'No customers yet.'}</p>
          )}
          {!loading && results.length === MAX_RESULTS && (
            <p className="px-3 py-2 text-xs text-gray-400">Showing the first {MAX_RESULTS} — type more to narrow it down.</p>
          )}
        </div>
      )}
    </div>
  )
}
