// QR codes for the leader code clock-in. Both libraries are loaded only when a
// code is shown or scanned, so nobody else downloads them.

// What the leader's QR holds. The prefix lets the scanner ignore any other QR
// code the camera happens to see.
const PREFIX = 'SWCLOCK:'
export const qrPayload = token => `${PREFIX}${token}`
export function tokenFromQr(text) {
  return typeof text === 'string' && text.startsWith(PREFIX) ? text.slice(PREFIX.length).trim() : null
}

// An SVG path ("M x y h1v1h-1z…") for the dark squares, plus the grid size,
// so the code can be drawn at any size in plain black on white.
export async function qrPath(text) {
  const { default: qrcode } = await import('qrcode-generator')
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const n = qr.getModuleCount()
  let d = ''
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`
    }
  }
  return { size: n, d }
}

// Reads QR codes from a playing <video>. Uses the phone's own detector when
// it has one (Android Chrome), else jsQR on a small canvas. Returns a
// function that resolves to the text of a QR in the current frame, or null.
export async function createQrReader() {
  if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats?.()
      if (!formats || formats.includes('qr_code')) {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] })
        return async video => {
          const found = await detector.detect(video)
          return found?.[0]?.rawValue || null
        }
      }
    } catch {
      // fall through to jsQR
    }
  }

  const { default: jsQR } = await import('jsqr')
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  return async video => {
    const w = video.videoWidth
    const h = video.videoHeight
    if (!w || !h) return null
    // Scale down: faster, and a QR held up to the camera is big anyway.
    const scale = Math.min(1, 640 / Math.max(w, h))
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data || null
  }
}
