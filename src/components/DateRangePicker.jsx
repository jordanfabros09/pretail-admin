import { useEffect, useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import Button from './ui/Button'
import { Field, Input } from './ui/Field'
import { PRESETS, formatRange, isValidRange, localISO } from '../lib/dates'

// Button showing the current range; opens a small panel with quick presets and custom dates.
export default function DateRangePicker({ value, onChange, align = 'right' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const today = localISO()
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  const valid = isValidRange(value)
  return (
    <div ref={ref} className="relative">
      <Button icon={CalendarDays} onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open} aria-label={`Date range: ${formatRange(value)}`}>{formatRange(value)}</Button>
      {open && (
        <div role="dialog" aria-label="Choose a date range" className={`absolute top-full z-30 mt-2 w-72 rounded-card border border-line bg-white p-3 shadow-modal ${align === 'right' ? 'right-0' : 'left-0'}`}>
          <div className="grid grid-cols-2 gap-1.5">
            {PRESETS.map((p) => (
              <button key={p.id} onClick={() => { onChange(p.range(new Date())); setOpen(false) }}
                className="rounded-lg border border-line px-2.5 py-1.5 text-left text-[12px] text-ink-2 hover:bg-surface">{p.label}</button>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
            <Field label="From" htmlFor="drp-from"><Input id="drp-from" type="date" value={value.from} max={today} onChange={(e) => onChange({ ...value, from: e.target.value })} /></Field>
            <Field label="To" htmlFor="drp-to"><Input id="drp-to" type="date" value={value.to} max={today} onChange={(e) => onChange({ ...value, to: e.target.value })} /></Field>
          </div>
          {!valid && <p role="alert" className="mt-2 text-[11px] text-danger">“From” must be on or before “To”.</p>}
        </div>
      )}
    </div>
  )
}
