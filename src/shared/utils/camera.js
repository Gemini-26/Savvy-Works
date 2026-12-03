// True when getUserMedia failed because the camera permission was refused
// (as opposed to no camera, or the camera being busy in another app).
export function isCameraBlocked(err) {
  const name = err?.name
  return name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError'
}
