import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

// Position logic for the floating clock button:
//  - drag it anywhere (mouse or finger); where you leave it is remembered on
//    this device. A short tap still opens it.
//  - it steps up out of the way of any bar marked data-clock-avoid (e.g. the
//    "You have unsaved changes" bar), so it never sits on a Save button.
//  - it stays above the phone's own back / home / menu buttons.
//  - its pop-up opens above or below, left or right, whichever has room.

const STORAGE_KEY = 'savvy.clockBubblePos'
const EDGE = 8            // px kept clear of the screen edges and of obstacles
const DRAG_THRESHOLD = 6  // px a finger must travel before a tap becomes a drag
const DESKTOP_MIN = 1024  // Tailwind's lg breakpoint

function readSaved() {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY))
    if (v && Number.isFinite(v.right) && Number.isFinite(v.bottom)) return v
  } catch { /* private mode / blocked storage */ }
  return null
}

function writeSaved(v) {
  try {
    if (v) localStorage.setItem(STORAGE_KEY, JSON.stringify(v))
    else localStorage.removeItem(STORAGE_KEY)
  } catch { /* ignore */ }
}

// Height of the phone's navigation bar. The Android app (Capacitor 8) writes it
// to --safe-area-inset-bottom on <html>; browsers on notched phones expose it
// as env(), which we can only read by measuring.
function safeBottom() {
  const injected = parseFloat(document.documentElement.style.getPropertyValue('--safe-area-inset-bottom'))
  if (Number.isFinite(injected)) return injected
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;bottom:0;height:env(safe-area-inset-bottom,0px);visibility:hidden;pointer-events:none'
  document.body.appendChild(probe)
  const h = probe.getBoundingClientRect().height
  probe.remove()
  return h || 0
}

// Where the button sits when nobody has moved it: bottom-right, above the
// technician tab bar on phones.
function defaultPos() {
  const desktop = window.innerWidth >= DESKTOP_MIN
  return { right: 16, bottom: (desktop ? 24 : 80) + safeBottom() }
}

const clamp = (v, min, max) => Math.min(Math.max(v, min), Math.max(min, max))

// panelWidth: the pop-up's widest size in px (it shrinks to fit narrow screens).
export function useFloatingBubble({ panelWidth = 256 } = {}) {
  // Callback ref: the button element lives in state so the layout maths can
  // re-run once it exists, without reading a ref while rendering.
  const [buttonEl, setButtonEl] = useState(null)
  const [saved, setSaved] = useState(readSaved)
  const [fallback, setFallback] = useState(defaultPos)
  const [dragPos, setDragPos] = useState(null)
  const [lift, setLift] = useState(0)
  const [placement, setPlacement] = useState({ above: true, offsetX: 0, width: panelWidth, maxHeight: 480 })
  // How far the button may go: measured from the screen in recompute(), so
  // rendering never has to touch the DOM.
  const [bounds, setBounds] = useState(null)
  const drag = useRef(null)
  const suppressClickUntil = useRef(0)

  const base = dragPos || saved || fallback

  // Keep the button on screen.
  const measureBounds = useCallback(() => {
    const w = buttonEl?.offsetWidth || 120
    const h = buttonEl?.offsetHeight || 40
    return {
      maxRight: window.innerWidth - w - EDGE,
      minBottom: EDGE + safeBottom(),
      maxBottom: window.innerHeight - h - EDGE,
    }
  }, [buttonEl])
  const fitTo = (p, b) => (b
    ? { right: clamp(p.right, EDGE, b.maxRight), bottom: clamp(p.bottom, b.minBottom, b.maxBottom) }
    : p)

  // Work out how far to lift the button off any keep-clear bar, and where its
  // pop-up has room. Cheap enough to run on every scroll frame.
  const recompute = useCallback(() => {
    const el = buttonEl
    if (!el) return
    const vw = window.innerWidth
    const vh = window.innerHeight
    const w = el.offsetWidth
    const h = el.offsetHeight
    const b = measureBounds()
    setBounds(prev => (prev && prev.maxRight === b.maxRight && prev.minBottom === b.minBottom && prev.maxBottom === b.maxBottom ? prev : b))
    const p = fitTo(base, b)
    const rect = { left: vw - p.right - w, right: vw - p.right, bottom: vh - p.bottom, top: vh - p.bottom - h }

    let nextLift = 0
    if (!drag.current?.moved) {
      for (const ob of document.querySelectorAll('[data-clock-avoid]')) {
        const o = ob.getBoundingClientRect()
        if (!o.width || !o.height) continue
        const overlapsX = rect.left < o.right && rect.right > o.left
        const overlapsY = rect.top < o.bottom && rect.bottom > o.top
        if (overlapsX && overlapsY) nextLift = Math.max(nextLift, rect.bottom - o.top + EDGE)
      }
      nextLift = Math.min(nextLift, Math.max(0, rect.top - EDGE))
    }
    setLift(prev => (prev === nextLift ? prev : nextLift))

    const top = rect.top - nextLift
    const spaceAbove = top - EDGE
    const spaceBelow = vh - (rect.bottom - nextLift) - EDGE - safeBottom()
    const above = spaceAbove >= 320 || spaceAbove >= spaceBelow
    // Line the pop-up up with the button's nearer screen edge, then nudge it
    // so it never runs off either side.
    const width = Math.min(panelWidth, vw - EDGE * 2)
    const alignLeft = rect.left + w / 2 < vw / 2
    const wanted = alignLeft ? rect.left : rect.right - width
    const left = clamp(wanted, EDGE, vw - EDGE - width)
    const next = {
      above,
      offsetX: Math.round(left - rect.left),   // relative to the button's left edge
      width,
      maxHeight: Math.max(160, Math.min(vh * 0.75, (above ? spaceAbove : spaceBelow) - EDGE)),
    }
    setPlacement(prev => (prev.above === next.above && prev.offsetX === next.offsetX && prev.width === next.width && Math.abs(prev.maxHeight - next.maxHeight) < 1 ? prev : next))
  }, [base, buttonEl, measureBounds, panelWidth])

  // Measuring the screen and storing the result is what a layout effect is
  // for; recompute() only sets state when a value actually changed.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useLayoutEffect(() => { recompute() }, [recompute])

  useEffect(() => {
    // Next animation frame, with a timer as back-up (frames pause while a
    // page is in the background).
    let frame = 0
    let timer = 0
    const run = () => {
      cancelAnimationFrame(frame); clearTimeout(timer)
      frame = 0; timer = 0
      recompute()
    }
    const schedule = () => {
      if (frame || timer) return
      frame = requestAnimationFrame(run)
      timer = setTimeout(run, 120)
    }
    const onResize = () => {
      setFallback(defaultPos())
      schedule()
    }
    window.addEventListener('scroll', schedule, { capture: true, passive: true })
    window.addEventListener('resize', onResize)
    // Keep-clear bars come and go as pages change (e.g. the unsaved-changes
    // bar appears on the first edit).
    const observer = new MutationObserver(schedule)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-clock-avoid', 'class', 'style'] })
    return () => {
      cancelAnimationFrame(frame); clearTimeout(timer)
      window.removeEventListener('scroll', schedule, { capture: true })
      window.removeEventListener('resize', onResize)
      observer.disconnect()
    }
  }, [recompute])

  function onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return
    const start = fitTo(base, measureBounds())
    // Start the drag from where the button is drawn (including any lift).
    drag.current = { x: e.clientX, y: e.clientY, right: start.right, bottom: start.bottom + lift, moved: false, id: e.pointerId }
  }

  function onPointerMove(e) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return
      d.moved = true
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
    }
    d.last = fitTo({ right: d.right - dx, bottom: d.bottom - dy }, measureBounds())
    setDragPos(d.last)
  }

  function endDrag(e) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (d.moved) {
      suppressClickUntil.current = performance.now() + 400
      if (d.last) { setSaved(d.last); writeSaved(d.last) }
      setDragPos(null)
    }
  }

  // A mouse drag ends with a click event; swallow it so dropping doesn't
  // toggle the pop-up. (Time-boxed: a finger drag often sends no click, and
  // the next real tap must still work.)
  function consumeDragClick() {
    if (performance.now() > suppressClickUntil.current) return false
    suppressClickUntil.current = 0
    return true
  }

  function resetPosition() {
    writeSaved(null)
    setSaved(null)
  }

  const shown = fitTo(base, bounds)
  return {
    attachButton: setButtonEl,
    style: { right: shown.right, bottom: shown.bottom + (dragPos ? 0 : lift) },
    placement,
    moved: !!saved,
    dragging: !!dragPos,
    resetPosition,
    consumeDragClick,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
    },
  }
}
