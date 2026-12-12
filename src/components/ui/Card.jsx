import { forwardRef } from 'react'
import { cn } from '../../lib/cn'

const Card = forwardRef(function Card({ className, children, ...props }, ref) {
  return (
    <div ref={ref} className={cn('rounded-card border border-line bg-white shadow-card', className)} {...props}>
      {children}
    </div>
  )
})
export default Card

// "Section heading" from Figma: title + muted subtitle, optional action on the right.
export function CardHeader({ title, subtitle, action }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <h3 className="text-[15px] font-bold tracking-tight text-ink">{title}</h3>
        {subtitle && <p className="text-[11px] text-ink-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}
