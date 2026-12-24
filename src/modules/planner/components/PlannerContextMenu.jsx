import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Plus } from 'lucide-react'

// Right-click menu on the planner grid. `x`/`y` are the pointer's viewport
// position; the menu is nudged back inside the window near the edges.
export default function PlannerContextMenu({ x, y, heading, items, onClose }) {
  const ref = useRef(null)
  const [pos, setPos] = useState({ left: x, top: y })

  useLayoutEffect(() => {
    const { width, height } = ref.current.getBoundingClientRect()
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      top:  Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    })
    ref.current.querySelector('button')?.focus({ preventScroll: true })
  }, [x, y])

  useEffect(() => {
    const outside = e => { if (!ref.current?.contains(e.target)) onClose() }
    const key = e => {
      if (e.key === 'Escape') return onClose()
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const buttons = [...ref.current.querySelectorAll('button')]
      const step = e.key === 'ArrowDown' ? 1 : -1
      const i = buttons.indexOf(document.activeElement)
      buttons[(i + step + buttons.length) % buttons.length].focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key)
    window.addEventListener('scroll', onClose, true)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key)
      window.removeEventListener('scroll', onClose, true)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={heading}
      onContextMenu={e => e.preventDefault()}
      className="fixed z-50 w-52 bg-white border border-gray-200 rounded-lg shadow-xl py-1"
      style={pos}
    >
      <div className="px-3 py-1.5 text-xs text-gray-500 border-b border-gray-100 truncate">{heading}</div>
      {items.map(item => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          onClick={() => { onClose(); item.onSelect() }}
          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left text-gray-700 hover:bg-gray-100 focus:bg-gray-100 focus:outline-none"
        >
          <Plus size={14} className="shrink-0" /> {item.label}
        </button>
      ))}
    </div>,
    document.body,
  )
}
