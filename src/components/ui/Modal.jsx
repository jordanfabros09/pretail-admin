import { useEffect, useRef } from 'react'
import { X, AlertTriangle } from 'lucide-react'
import Button from './Button'
import { cn } from '../../lib/cn'

// Base dialog. Closes with Escape or by clicking the dark backdrop.
export default function Modal({ open, onClose, title, description, icon: Icon, iconTone = 'blue', children, footer, width = 'max-w-xl' }) {
  const box = useRef(null)
  const openerRef = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose            // always the latest callback, without re-running the effect below
  // Remember the button that opened us NOW (during render). A field with autoFocus grabs focus before any effect runs,
  // so waiting for an effect would remember the dialog's own input instead.
  if (open && openerRef.current === null && typeof document !== 'undefined') openerRef.current = document.activeElement
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape') return closeRef.current?.()
      if (e.key !== 'Tab' || !box.current) return
      const items = [...box.current.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement)
      if (items.length === 0) { e.preventDefault(); box.current.focus(); return }
      const first = items[0]; const last = items[items.length - 1]
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    // move focus into the dialog (unless a field inside already took it, e.g. autoFocus)
    if (box.current && !box.current.contains(document.activeElement)) {
      const firstField = box.current.querySelector('input:not([disabled]), select:not([disabled]), textarea:not([disabled])') || box.current.querySelector(FOCUSABLE)
      ;(firstField || box.current).focus()
    }
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''
      const opener = openerRef.current; openerRef.current = null              // give focus back to whatever opened us
      if (opener && opener.focus && opener !== document.body && document.contains(opener)) opener.focus() }
  }, [open])      // only when it opens or closes — NOT every time the page behind it re-renders

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-navy/50" onClick={onClose} />
      <div ref={box} tabIndex={-1} className={cn('relative max-h-[90vh] w-full overflow-y-auto rounded-card border border-line bg-white p-5 shadow-modal outline-none', width)}>
        <div className="mb-4 flex items-start gap-3">
          {Icon && (
            <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
              iconTone === 'danger' ? 'bg-danger-soft text-danger' : 'bg-brand-soft text-brand')}>
              <Icon size={17} />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-bold text-ink">{title}</h2>
            {description && <p className="mt-0.5 text-[11px] text-ink-muted">{description}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-md p-1 text-ink-faint hover:bg-surface hover:text-ink"><X size={16} /></button>
        </div>
        {children}
        {footer && <div className="mt-5 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  )
}

// Confirmation dialog for destructive actions (matches the red "Deactivate" dialogs in Figma).
export function ConfirmDialog({ open, onClose, onConfirm, title, description, impact, confirmLabel = 'Confirm', loading }) {
  return (
    <Modal
      open={open} onClose={onClose} title={title} description={description}
      icon={AlertTriangle} iconTone="danger" width="max-w-md"
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="danger" loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
      </>}
    >
      {impact && <div className="rounded-lg bg-danger-soft px-3 py-2.5 text-[11px] text-danger">{impact}</div>}
    </Modal>
  )
}
