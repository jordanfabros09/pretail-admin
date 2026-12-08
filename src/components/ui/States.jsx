import { Inbox, AlertCircle, Loader2 } from 'lucide-react'
import Button from './Button'

export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-[12px] text-ink-muted" role="status">
      <Loader2 size={16} className="animate-spin text-brand" /> {label}
    </div>
  )
}

export function EmptyState({ title = 'Nothing here yet', message, action, icon: Icon = Inbox }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface text-ink-faint"><Icon size={18} /></div>
      <p className="text-[13px] font-bold text-ink">{title}</p>
      {message && <p className="max-w-sm text-[11px] text-ink-muted">{message}</p>}
      {action}
    </div>
  )
}

export function ErrorState({ message = 'Something went wrong while loading this data.', onRetry }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-danger-soft text-danger"><AlertCircle size={18} /></div>
      <p className="text-[13px] font-bold text-ink">Couldn’t load data</p>
      <p className="max-w-sm text-[11px] text-ink-muted">{message}</p>
      {onRetry && <Button onClick={onRetry}>Try again</Button>}
    </div>
  )
}
