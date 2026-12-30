import { useEffect, useRef, useState } from 'react'

const EDGE = 80        // px from the top/bottom of the screen where it starts scrolling
const MAX_SPEED = 16   // px per frame

// Drag rows of a list up and down by a handle, with a mouse or a finger.
// While dragging, rows only slide with CSS transforms; the new order is
// handed to onReorder(ids) once, on drop. Holding a row near the top or
// bottom of the screen scrolls the page. Escape cancels. Arrow up/down on
// a focused handle moves the row one place.
//
//   const { listRef, draggingId, rowStyle, handleProps } = useDragReorder(ids, onReorder)
//   <ul ref={listRef}> <li data-drag-row style={rowStyle(id)}> <button {...handleProps(id)}>
export function useDragReorder(ids, onReorder) {
  const listRef = useRef(null)
  const stopRef = useRef(null)
  const [drag, setDrag] = useState(null) // { id, from, to, dy, height }

  // Leaving the screen mid-drag must not leave listeners behind.
  useEffect(() => () => stopRef.current?.(), [])

  function move(from, to) {
    if (from === to || to < 0 || to >= ids.length) return
    const next = [...ids]
    next.splice(to, 0, ...next.splice(from, 1))
    onReorder(next)
  }

  function start(e, id) {
    if (e.button !== 0 || !e.isPrimary || stopRef.current) return
    const from = ids.indexOf(id)
    const rows = [...listRef.current.querySelectorAll('[data-drag-row]')].map(el => {
      const r = el.getBoundingClientRect()
      return { mid: r.top + window.scrollY + r.height / 2, height: r.height }
    })
    if (from < 0 || rows.length !== ids.length) return
    e.preventDefault()

    const pointerId = e.pointerId
    const startY = e.clientY + window.scrollY
    let clientY = e.clientY
    let to = from
    let frame = 0

    function update() {
      const dy = clientY + window.scrollY - startY
      const centre = rows[from].mid + dy
      to = rows.filter((r, i) => i !== from && r.mid < centre).length
      setDrag({ id, from, to, dy, height: rows[from].height })
    }
    function autoScroll() {
      const over = clientY < EDGE ? clientY - EDGE : Math.max(0, clientY - (window.innerHeight - EDGE))
      if (over) {
        const before = window.scrollY
        window.scrollBy({ top: Math.max(-1, Math.min(1, over / EDGE)) * MAX_SPEED, behavior: 'instant' })
        if (window.scrollY !== before) update()
      }
      frame = requestAnimationFrame(autoScroll)
    }
    function stop() {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey)
      stopRef.current = null
      setDrag(null)
    }
    function onMove(ev) {
      if (ev.pointerId !== pointerId) return
      clientY = ev.clientY
      update()
    }
    function onUp(ev) {
      if (ev.pointerId !== pointerId) return
      stop()
      move(from, to)
    }
    function onCancel(ev) { if (ev.pointerId === pointerId) stop() }
    function onKey(ev) { if (ev.key === 'Escape') stop() }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey)
    stopRef.current = stop
    update()
    frame = requestAnimationFrame(autoScroll)
  }

  function rowStyle(id) {
    if (!drag) return undefined
    if (id === drag.id) return { transform: `translateY(${drag.dy}px)`, position: 'relative', zIndex: 10 }
    const i = ids.indexOf(id)
    let shift = 0
    if (i > drag.from && i <= drag.to) shift = -drag.height
    else if (i < drag.from && i >= drag.to) shift = drag.height
    return { transform: `translateY(${shift}px)`, transition: 'transform 150ms' }
  }

  function handleProps(id) {
    return {
      onPointerDown: e => start(e, id),
      onKeyDown: e => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
        e.preventDefault()
        const from = ids.indexOf(id)
        move(from, from + (e.key === 'ArrowUp' ? -1 : 1))
      },
      style: { touchAction: 'none' },
    }
  }

  return { listRef, draggingId: drag?.id ?? null, rowStyle, handleProps }
}
