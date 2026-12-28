import { useRef } from 'react'
import { styleTermsLines } from '../utils/termsStyle'

// A quote's / invoice's Terms, with the payment terms in red as on the PDF.
export function TermsText({ text }) {
  if (!text) return <p className="text-sm text-gray-800">—</p>
  return (
    <div className="text-sm text-gray-800 whitespace-pre-wrap break-words">
      {styleTermsLines(text).map((l, i) => (
        <div key={i} className={`${l.red ? 'text-red-600' : ''} ${l.heading ? 'font-semibold' : ''}`}>{l.text || '\u00a0'}</div>
      ))}
    </div>
  )
}

// The editable Terms box. A textarea can only have one colour, so its own text
// is see-through and a copy right behind it shows the colours. Both must wrap
// the same way: same box, font and scrollbar, and no bold.
const boxCls = 'w-full px-3 py-2 text-sm leading-5 rounded border whitespace-pre-wrap break-words overflow-y-scroll'

export function TermsBox({ value, onChange, placeholder }) {
  const behind = useRef(null)
  return (
    <div className="relative">
      <div ref={behind} aria-hidden="true" className={`${boxCls} absolute inset-0 border-transparent bg-white text-gray-900 pointer-events-none`}>
        {styleTermsLines(value).map((l, i) => (
          <div key={i} className={l.red ? 'text-red-600' : ''}>{l.raw || '\u200b'}</div>
        ))}
      </div>
      <textarea rows={12} value={value || ''} placeholder={placeholder}
        onChange={e => onChange(e.target.value)}
        onScroll={e => { if (behind.current) behind.current.scrollTop = e.target.scrollTop }}
        style={{ color: 'transparent', caretColor: '#6b7280' }}
        className={`${boxCls} relative block border-gray-300 bg-transparent placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y`} />
    </div>
  )
}
