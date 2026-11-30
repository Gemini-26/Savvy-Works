// Fills a message template from General Settings › Messages.
//   {name}        replaced with the value ('' when missing)
//   [ ... ]       left out entirely if any {placeholder} inside it is empty
// e.g. 'Quote {ref}[ for {title}]' → 'Quote Q-00012 for Geyser' or 'Quote Q-00012'
export function fillTemplate(template, values) {
  const val = key => {
    const v = values[key]
    return v == null ? '' : String(v)
  }
  const optional = String(template ?? '').replace(/\[([^[\]]*)\]/g, (_, inner) => {
    const keys = [...inner.matchAll(/\{(\w+)\}/g)].map(m => m[1])
    return keys.every(k => val(k)) ? inner : ''
  })
  return optional.replace(/\{(\w+)\}/g, (_, k) => val(k))
}

// The placeholders each message offers, for the help text on the settings page.
export const MESSAGE_PLACEHOLDERS = {
  quoteWhatsapp: ['customer', 'ref', 'title', 'total', 'valid_until'],
  invoiceWhatsapp: ['customer', 'ref', 'title', 'total', 'link'],
  receiptWhatsapp: ['customer', 'ref', 'title', 'title_or_ref', 'total'],
}
