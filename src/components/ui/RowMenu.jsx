import { useEffect, useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { cn } from '../../lib/cn'

// "⋯" menu at the end of a table row. items: [{ label, icon, onClick, danger }]
export default function RowMenu({ items, label = 'More actions' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div ref={ref} className="relative inline-block">
      <button onClick={(e) => { e.stopPropagation(); setOpen((o) => !o) }} aria-label={label} aria-haspopup="menu" aria-expanded={open}
        className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink"><MoreHorizontal size={16} /></button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-44 overflow-hidden rounded-lg border border-line bg-white py-1 shadow-modal">
          {items.map((it) => (
            <button key={it.label} role="menuitem" onClick={(e) => { e.stopPropagation(); setOpen(false); it.onClick() }}
              className={cn('flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] hover:bg-surface', it.danger ? 'text-danger' : 'text-ink-2')}>
              {it.icon && <it.icon size={14} />} {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
