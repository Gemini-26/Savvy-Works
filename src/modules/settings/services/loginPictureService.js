import { supabase } from '../../../lib/supabase'
import { LOGIN_BUCKET } from '../../../shared/loginScreen'

const MAX_SIDE = 1600
const MAX_BYTES = 2 * 1024 * 1024

const toBlob = (canvas, type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality))

function hasTransparency(ctx, w, h) {
  const { data } = ctx.getImageData(0, 0, w, h)
  let clear = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] < 128) clear++
  // A few soft edge pixels don't make a cut-out.
  return clear > (data.length / 4) * 0.02
}

// Shrinks the picture so the login page stays quick on mobile data. Keeps a
// removed background see-through. Resolves to { blob, ext, cutout }.
export async function prepareLoginPicture(file) {
  let bitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('That file could not be opened as a picture. Please use a JPG, PNG or WebP.')
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d')
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()

  const cutout = hasTransparency(ctx, canvas.width, canvas.height)
  let blob = await toBlob(canvas, 'image/webp', 0.82)
  // Safari can't write WebP and silently returns a PNG: fine for a cut-out,
  // far too big for a photo.
  if (blob?.type !== 'image/webp' && !cutout) blob = await toBlob(canvas, 'image/jpeg', 0.82)
  if (!blob) throw new Error('That picture could not be prepared. Please try another one.')
  if (blob.size > MAX_BYTES) throw new Error('That picture is still over 2 MB after shrinking. Please use a smaller one.')
  return { blob, cutout, ext: { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' }[blob.type] }
}

function friendly(error) {
  if (/bucket not found/i.test(error.message || '')) {
    return new Error('Picture uploads aren’t switched on in the database yet (migration 20261230090000).')
  }
  return error
}

export async function uploadLoginPicture(companyId, file) {
  if (!companyId) throw new Error('Your profile is not ready yet. Please try again.')
  const { blob, ext, cutout } = await prepareLoginPicture(file)
  const path = `${companyId}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage
    .from(LOGIN_BUCKET)
    .upload(path, blob, { contentType: blob.type, cacheControl: '31536000' })
  if (error) throw friendly(error)
  return { path, cutout }
}

// Every uploaded picture, newest first.
export async function listLoginPictures(companyId) {
  if (!companyId) return []
  const { data, error } = await supabase.storage
    .from(LOGIN_BUCKET)
    .list(companyId, { limit: 100, sortBy: { column: 'created_at', order: 'desc' } })
  if (error) throw friendly(error)
  return (data ?? []).filter(f => f.id).map(f => `${companyId}/${f.name}`)
}

export async function deleteLoginPicture(path) {
  const { data, error } = await supabase.storage.from(LOGIN_BUCKET).remove([path])
  if (error) throw friendly(error)
  if (!data?.length) throw new Error('That picture could not be deleted.')
}
