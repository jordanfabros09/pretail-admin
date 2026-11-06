import { cn } from '../../lib/cn'

// Colour pairs taken from the Figma status badges.
const TONES = {
  neutral: 'bg-surface text-ink-muted',
  success: 'bg-success-soft text-success',
  info: 'bg-brand-soft text-brand-dark',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  violet: 'bg-violet-soft text-violet',
}

export default function Badge({ tone = 'neutral', children, className }) {
  return (
    <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-[9px] py-[5px] text-[11px]', TONES[tone], className)}>
      {children}
    </span>
  )
}
