import Card from './Card'
import Badge from './Badge'
import { cn } from '../../lib/cn'

const ICON_TONES = {
  blue: 'bg-brand-soft text-brand',
  violet: 'bg-violet-soft text-violet',
  green: 'bg-success-soft text-success',
  amber: 'bg-warning-soft text-warning',
}
const ACCENTS = { blue: 'bg-brand', violet: 'bg-violet', green: 'bg-success', amber: 'bg-warning' }

// KPI card: tinted icon chip + badge on top, big tabular value, muted label, thin accent on hover.
export default function StatCard({ icon: Icon, tone = 'blue', badge, badgeTone = 'neutral', value, label, loading }) {
  return (
    <Card className="group relative flex min-h-[126px] flex-col justify-between gap-3 overflow-hidden p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift">
      <span aria-hidden className={cn('absolute inset-x-0 top-0 h-0.5 origin-left scale-x-0 transition-transform duration-300 group-hover:scale-x-100', ACCENTS[tone])} />
      <div className="flex items-start justify-between">
        <div className={cn('flex h-9 w-9 items-center justify-center rounded-xl ring-1 ring-inset ring-current/5', ICON_TONES[tone])}>
          {Icon && <Icon size={17} />}
        </div>
        {badge && <Badge tone={badgeTone}>{badge}</Badge>}
      </div>
      <div>
        {loading
          ? <div className="skeleton h-[26px] w-24 rounded" />
          : <p className="text-[25px] font-bold leading-none tracking-[-.03em] text-ink tabular-nums">{value}</p>}
        <p className="mt-2 text-[11px] font-medium text-ink-muted">{label}</p>
      </div>
    </Card>
  )
}
