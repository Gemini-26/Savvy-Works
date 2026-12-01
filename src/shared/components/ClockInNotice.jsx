import { AlertTriangle } from 'lucide-react'

// An invisible break opportunity, so long "A/B/C" runs wrap after a slash.
const WRAP_POINT = String.fromCharCode(0x200b)

// The big red-and-black notice shown before anyone clocks in (themselves or a
// team member) from the floating clock button. Wording and on/off live in
// General Settings › Clock-in Button › Clock-in notice.
export default function ClockInNotice({ text, onContinue, onCancel }) {
  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/80 p-4" role="alertdialog" aria-modal="true" aria-labelledby="clock-notice-title">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border-4 border-red-600 bg-black text-white shadow-[0_0_40px_rgba(220,38,38,0.6)]">
        <div className="flex items-center justify-center gap-3 bg-red-600 px-5 py-4">
          <AlertTriangle size={30} className="shrink-0 animate-pulse" />
          <h2 id="clock-notice-title" className="text-xl sm:text-2xl font-black uppercase tracking-wide text-center">Important notice</h2>
          <AlertTriangle size={30} className="shrink-0 animate-pulse" />
        </div>

        <p className="px-4 sm:px-7 py-6 text-base sm:text-xl font-extrabold leading-snug text-center whitespace-pre-line">
          {text.split('/').join('/' + WRAP_POINT)}
        </p>

        <div className="flex flex-col gap-2 border-t-4 border-red-600 bg-black px-5 py-4 sm:flex-row-reverse">
          <button
            type="button"
            autoFocus
            onClick={onContinue}
            className="flex-1 rounded-xl bg-red-600 py-3.5 text-base font-black uppercase tracking-wide text-white hover:bg-red-500 active:bg-red-700"
          >
            I understand — continue
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border-2 border-gray-600 px-5 py-3 text-sm font-bold text-gray-300 hover:bg-gray-900"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
