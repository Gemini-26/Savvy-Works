// Reload the app with the newest version.
//
// The app is cached on the phone (service worker), and a phone that keeps the
// app open all day carries on with the version it opened with. This asks for
// the latest version first, waits (briefly) for it to take over, then reloads.
export async function refreshApp() {
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null
    if (reg) {
      await withTimeout(reg.update(), 5000)
      const incoming = reg.installing || reg.waiting
      if (incoming) {
        incoming.postMessage?.({ type: 'SKIP_WAITING' })
        await withTimeout(new Promise(resolve => {
          if (incoming.state === 'activated') return resolve()
          incoming.addEventListener('statechange', () => { if (incoming.state === 'activated') resolve() })
        }), 8000)
      }
    }
  } catch {
    // No signal or no service worker: a plain reload still helps.
  }
  window.location.reload()
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise(resolve => setTimeout(resolve, ms))])
}
