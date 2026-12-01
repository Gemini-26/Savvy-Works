import { useCallback, useState } from 'react'
import PersonPhotosModal from '../components/PersonPhotosModal'

// A photo of each person a Team Leader is about to clock in:
//   const { askPersonPhotos, personPhotosDialog } = usePersonPhotos()
//   const photos = await askPersonPhotos(people)   // { [id]: blob } or null if cancelled
export function usePersonPhotos() {
  const [pending, setPending] = useState(null)   // { people, resolve }
  const askPersonPhotos = useCallback(people => new Promise(resolve => setPending({ people, resolve })), [])
  const settle = result => { pending?.resolve(result); setPending(null) }
  const personPhotosDialog = pending
    ? <PersonPhotosModal people={pending.people} onDone={settle} onCancel={() => settle(null)} />
    : null
  return { askPersonPhotos, personPhotosDialog }
}
