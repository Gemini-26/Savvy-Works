import { useEffect, useRef, useState } from 'react'
import { Camera, RotateCcw, RefreshCw } from 'lucide-react'
import CameraBlockedHelp from './CameraBlockedHelp'
import { isCameraBlocked } from '../utils/camera'

// A plain photo (no face matching): the front camera for a selfie, or the
// back camera (facing="environment") for a Team Leader photographing someone.
// Calls onChange(blob | null) whenever the taken photo changes.
export default function SelfieCapture({ onChange, facing: initialFacing = 'user', takeLabel = 'Take selfie' }) {
  const [facing, setFacing] = useState(initialFacing)
  const mirror = facing === 'user'
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const [photoUrl, setPhotoUrl] = useState(null)
  const [problem, setProblem] = useState(null)
  const [blocked, setBlocked] = useState(false)
  const [ready, setReady] = useState(false)
  const [retake, setRetake] = useState(0)

  useEffect(() => {
    if (photoUrl) return
    let stopped = false
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setProblem('This phone or browser has no camera access. Try the Savvy Works app or Chrome.')
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 640 } },
          audio: false,
        })
        if (stopped) { stream.getTracks().forEach(t => t.stop()); return }
        streamRef.current = stream
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          await video.play().catch(() => {})
          setReady(true)
        }
      } catch (err) {
        if (stopped) return
        const isBlocked = isCameraBlocked(err)
        setBlocked(isBlocked)
        setProblem(isBlocked
          ? 'Camera blocked'
          : 'The camera could not be opened. Close other camera apps and try again.')
      }
    }
    start()
    return () => {
      stopped = true
      streamRef.current?.getTracks().forEach(t => t.stop())
      streamRef.current = null
      setReady(false)
    }
  }, [photoUrl, retake, facing])

  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl) }, [photoUrl])

  function takePhoto() {
    const video = videoRef.current
    if (!video?.videoWidth) return
    const size = Math.min(video.videoWidth, video.videoHeight)
    const canvas = document.createElement('canvas')
    canvas.width = 480
    canvas.height = 480
    const ctx = canvas.getContext('2d')
    // Mirror a selfie, like the preview, and crop to a square.
    if (mirror) {
      ctx.translate(480, 0)
      ctx.scale(-1, 1)
    }
    ctx.drawImage(video, (video.videoWidth - size) / 2, (video.videoHeight - size) / 2, size, size, 0, 0, 480, 480)
    canvas.toBlob(blob => {
      if (!blob) return
      setPhotoUrl(URL.createObjectURL(blob))
      onChange(blob)
    }, 'image/jpeg', 0.85)
  }

  function again() {
    setPhotoUrl(null)
    onChange(null)
    setProblem(null)
    setBlocked(false)
    setRetake(n => n + 1)
  }

  return (
    <div className="space-y-2">
      <div className="relative mx-auto w-full max-w-[260px] aspect-square rounded-full overflow-hidden border-4 border-blue-500" style={{ background: '#000' }}>
        {photoUrl ? (
          <img src={photoUrl} alt="Your selfie" className="w-full h-full object-cover" />
        ) : problem ? (
          <div className="w-full h-full flex items-center justify-center p-6 text-center text-sm" style={{ color: '#fde68a' }}>{problem}</div>
        ) : (
          <video ref={videoRef} playsInline muted className="w-full h-full object-cover" style={mirror ? { transform: 'scaleX(-1)' } : undefined} />
        )}
      </div>
      {photoUrl ? (
        <button type="button" onClick={again} className="w-full flex items-center justify-center gap-2 border border-gray-300 text-gray-700 text-sm font-semibold py-2 rounded-lg">
          <RotateCcw size={15} /> Take it again
        </button>
      ) : blocked ? (
        <CameraBlockedHelp onRetry={again} compact />
      ) : problem ? (
        <button type="button" onClick={again} className="w-full flex items-center justify-center gap-2 border border-gray-300 text-gray-700 text-sm font-semibold py-2 rounded-lg">
          <RotateCcw size={15} /> Try the camera again
        </button>
      ) : (
        <div className="flex gap-2">
          <button type="button" disabled={!ready} onClick={takePhoto} className="flex-1 flex items-center justify-center gap-2 bg-blue-600 text-white text-sm font-semibold py-2.5 rounded-lg disabled:opacity-50">
            <Camera size={16} /> {takeLabel}
          </button>
          <button type="button" onClick={() => setFacing(f => (f === 'user' ? 'environment' : 'user'))}
            className="px-3 border border-gray-300 text-gray-600 rounded-lg" title="Switch camera" aria-label="Switch camera">
            <RefreshCw size={16} />
          </button>
        </div>
      )}
    </div>
  )
}
