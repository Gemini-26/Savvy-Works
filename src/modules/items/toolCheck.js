// Tool & Inventory checks — the printed tool sheet, in the app. A check counts
// the tools in a person's own Tools list(s). Every check saves a frozen copy
// of the tools and of the annexure wording below, so changing either later
// never rewrites a past check.

export const ANNEXURE_TITLE = 'Annexure – Tool & Inventory Check Acknowledgement'

export const ANNEXURE_TEXT = [
  'I, the undersigned technician, acknowledge that it is my responsibility to ensure that all allocated tools, equipment and inventory are present in my company vehicle at the time of inspection, as required by company policies and procedures.',
  'I confirm that I have been given the opportunity to verify the checklist, identify any discrepancies and provide feedback or explanations regarding missing items.',
  'I acknowledge that any missing tools or inventory resulting from my negligence or failure to comply with company procedures will be my responsibility. I agree that the company may recover the replacement costs through authorised salary deductions, commencing on the next applicable payday, in accordance with my employment agreement and company policies.',
].join('\n\n')

// The saved shape of one counted tool.
// tools: from fetchPersonTools(); answers: { [tool.key]: { actual, serial, note } }
export function buildToolCheckItems(tools, answers) {
  return tools.map(t => {
    const a = answers[t.key] || {}
    return {
      key: t.key,
      asset_id: t.asset_id,
      list: t.list || null,
      name: t.name,
      expected: Number(t.expected_qty) || 0,
      actual: Number(a.actual),
      serial: (a.serial || '').trim() || null,
      note: (a.note || '').trim() || null,
    }
  })
}

export function isCounted(answer) {
  return answer != null && answer.actual !== '' && answer.actual != null && !Number.isNaN(Number(answer.actual)) && Number(answer.actual) >= 0
}

export const shortBy = item => Math.max(0, (Number(item.expected) || 0) - (Number(item.actual) || 0))

// The badge on a saved check.
export function toolCheckBadge(check) {
  if (check.missing_count) return { label: `${check.missing_count} short`, cls: 'bg-red-50 text-red-700' }
  return { label: 'All there', cls: 'bg-green-50 text-green-700' }
}

// Groups items by the list they came from (only when there was more than one list).
export function groupByList(items) {
  const groups = []
  for (const item of items) {
    const title = item.list || null
    let g = groups.find(x => x.title === title)
    if (!g) { g = { title, items: [] }; groups.push(g) }
    g.items.push(item)
  }
  return groups
}
