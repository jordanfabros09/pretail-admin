import { cn } from '../../lib/cn'

export const initialsOf = (name = '') => name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?'

// Round initials badge used in tables (blue, or violet for VIP / Super Admin).
export default function Avatar({ name, tone = 'blue', size = 'sm' }) {
  return (
    <div aria-hidden="true" className={cn('flex shrink-0 items-center justify-center rounded-full font-bold',
      tone === 'violet' ? 'bg-violet-soft text-violet' : 'bg-brand-soft text-brand-dark',
      size === 'lg' ? 'h-11 w-11 text-[14px]' : 'h-7 w-7 text-[10px]')}>{initialsOf(name)}</div>
  )
}
