import { useEffect, useRef } from 'react'
import { invalidEmails, normalizeEmails } from '../utils/emails'

// A contact email box that takes one address or several separated by commas.
// The form won't submit while any entry isn't a valid address (the browser
// shows which one), and leaving the box tidies it to "a@x.com, b@y.com".
// A plain type="email" box can't be used: it rejects commas outright.
export default function EmailsInput({ value, onChange, placeholder = 'name@example.com — separate several with a comma', ...rest }) {
  const ref = useRef(null)

  useEffect(() => {
    const bad = invalidEmails(value)
    ref.current?.setCustomValidity(
      bad.length ? `Not a valid email: ${bad.join(', ')}. Separate several emails with a comma.` : '',
    )
  }, [value])

  return (
    <input
      ref={ref}
      type="text"
      inputMode="email"
      autoComplete="email"
      spellCheck={false}
      autoCapitalize="none"
      placeholder={placeholder}
      title="One email, or several separated by a comma"
      {...rest}
      value={value ?? ''}
      onChange={e => onChange(e.target.value)}
      onBlur={e => {
        const tidy = normalizeEmails(e.target.value)
        if (tidy !== e.target.value) onChange(tidy)
        rest.onBlur?.(e)
      }}
    />
  )
}
