import { Loader2 } from 'lucide-react'
import { cn } from '../../lib/cn'

const VARIANTS = {
  primary: 'bg-brand text-white border-brand hover:bg-brand-dark hover:border-brand-dark',
  secondary: 'bg-white text-ink-2 border-line-strong hover:bg-surface',
  danger: 'bg-danger text-white border-danger hover:opacity-90',
  ghost: 'bg-transparent text-ink-muted border-transparent hover:bg-surface',
}

export default function Button({ variant = 'secondary', icon: Icon, loading, children, className, disabled, ...props }) {
  return (
    <button
      disabled={disabled || loading}
      className={cn(
        'inline-flex h-[38px] items-center justify-center gap-2 whitespace-nowrap rounded-lg border px-3.5 text-[13px] transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-60',
        VARIANTS[variant], className,
      )}
      {...props}
    >
      {loading ? <Loader2 size={15} className="animate-spin" /> : Icon && <Icon size={15} />}
      {children}
    </button>
  )
}
