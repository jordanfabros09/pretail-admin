import { forwardRef } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '../../lib/cn'

// A labelled form field with an optional validation message.
export function Field({ label, error, children, htmlFor }) {
  return (
    <div>
      {label && <label htmlFor={htmlFor} className="field-label">{label}</label>}
      {children}
      {error && <p role="alert" className="mt-1 text-[11px] text-danger">{error}</p>}
    </div>
  )
}

export const Input = forwardRef(function Input({ error, className, ...props }, ref) {
  return <input ref={ref} className={cn('field-input', error && 'has-error', className)} {...props} />
})

export const Select = forwardRef(function Select({ error, className, children, ...props }, ref) {
  return (
    <div className="relative">
      <select ref={ref} className={cn('field-input appearance-none pr-8', error && 'has-error', className)} {...props}>
        {children}
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted" />
    </div>
  )
})
