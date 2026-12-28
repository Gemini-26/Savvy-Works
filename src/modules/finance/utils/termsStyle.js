// How the free-text Terms box of a quote or invoice is coloured, line by line.
// The box is plain text, so the red part is worked out from the headings: the
// payment terms under a "Terms:" line are red, up to the next section (a line
// starting in CAPITALS, e.g. BANKING DETAILS). A line starting with "! " is
// red anywhere, as in General Settings › Document Templates.
const TERMS_HEADING = /^#*\s*terms\s*:?$/i
const NEW_SECTION   = /^#*\s*[A-Z]{3,}\s+(&|[A-Z]{3,})/
const WARRANTY      = /(warranty|guarantee)\s+on\s+workmanship\s*:?$/i

export function styleTermsLines(text) {
  let inTerms = false
  return String(text ?? '').replace(/\r\n/g, '\n').split('\n').map(raw => {
    const line = raw.trim()
    const isTerms = TERMS_HEADING.test(line)
    const isSection = NEW_SECTION.test(line) || WARRANTY.test(line) || /^#+\s/.test(line)
    if (isTerms) inTerms = true
    else if (isSection) inTerms = false
    const marked = line.startsWith('! ')
    return {
      raw,
      text: raw.replace(/^\s*(!|#{1,2})\s+/, ''),   // without the markers
      heading: isTerms || (isSection && line.length <= 80),
      red: marked || (inTerms && !isTerms && line !== ''),
    }
  })
}
