import { Lock } from 'lucide-react'

// Stands in for the Edit button when General Settings locks editing.
export default function EditLockedNote({ reason }) {
  return (
    <span title={reason}
      className="inline-flex items-center gap-1.5 px-3 py-2 rounded text-sm font-medium border border-gray-200 bg-gray-50 text-gray-500 cursor-help">
      <Lock size={14} /> Editing locked
    </span>
  )
}
