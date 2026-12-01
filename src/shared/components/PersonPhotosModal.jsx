import { useState } from 'react'
import { X } from 'lucide-react'
import SelfieCapture from './SelfieCapture'

// A Team Leader clocking people in takes a photo of each one with the back
// camera, one after another. onDone({ [personId]: blob }) once every photo is
// taken; onCancel() backs out (nobody is clocked in).
export default function PersonPhotosModal({ people, onDone, onCancel }) {
  const [index, setIndex] = useState(0)
  const [photos, setPhotos] = useState({})
  const [current, setCurrent] = useState(null)
  const person = people[index]
  const last = index === people.length - 1

  function next() {
    const all = { ...photos, [person.id]: current }
    setPhotos(all)
    if (last) {
      onDone(all)
    } else {
      setCurrent(null)
      setIndex(i => i + 1)
    }
  }

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="person-photo-title">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-[94vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
          <h2 id="person-photo-title" className="text-base font-bold text-gray-900">
            Photo of {person.full_name?.trim() || 'this person'}
            {people.length > 1 && <span className="ml-1.5 text-xs font-medium text-gray-400">{index + 1} of {people.length}</span>}
          </h2>
          <button type="button" onClick={onCancel} className="text-gray-400 hover:text-gray-600" aria-label="Cancel clock-in"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 space-y-3">
          <p className="text-sm text-gray-600">
            Take a clear photo of <b>{person.full_name?.trim()}</b>'s face. The office sees it with their clock-in.
          </p>
          {/* key: a fresh camera for each person */}
          <SelfieCapture key={person.id} facing="environment" takeLabel="Take photo" onChange={setCurrent} />
          <button type="button" disabled={!current} onClick={next}
            className="w-full bg-blue-600 text-white text-sm font-semibold py-2.5 rounded-lg disabled:opacity-40">
            {last ? `Clock in ${people.length === 1 ? person.full_name?.trim() : `all ${people.length}`}` : 'Next person'}
          </button>
        </div>
      </div>
    </div>
  )
}
