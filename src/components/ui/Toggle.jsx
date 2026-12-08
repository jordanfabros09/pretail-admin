import { cn } from '../../lib/cn'

// On/off switch (accessible: role="switch"). Pass `locked` for a setting that is always on.
export default function Toggle({ checked, onChange, label, description, disabled, locked }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line py-3 last:border-0">
      <div className="min-w-0"><p className="text-[12px] text-ink">{label}</p>{description && <p className="text-[10px] text-ink-muted">{description}</p>}</div>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled || locked} onClick={() => onChange?.(!checked)}
        className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed', checked ? 'bg-brand' : 'bg-line-strong', (disabled || locked) && 'opacity-60')}>
        <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
      </button>
    </div>
  )
}
