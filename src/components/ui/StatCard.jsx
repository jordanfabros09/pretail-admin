import Card from './Card'
import Badge from './Badge'
import { cn } from '../../lib/cn'

const ICON_TONES = {
  blue: 'bg-brand-soft text-brand',
  violet: 'bg-violet-soft text-violet',
  green: 'bg-success-soft text-success',
  amber: 'bg-warning-soft text-warning',
}

// KPI card: icon chip + badge on top, big value, muted label.
export default function StatCard({ icon: Icon, tone = 'blue', badge, badgeTone = 'neutral', value, label, loading }) {
  return (
    <Card className="flex flex-col gap-2.5 p-4">
      <div className="flex items-start justify-between">
        <div className={cn('flex h-8 w-8 items-center justify-center rounded-lg', ICON_TONES[tone])}>
          {Icon && <Icon size={16} />}
        </div>
        {badge && <Badge tone={badgeTone}>{badge}</Badge>}
      </div>
      {loading
        ? <div className="h-[26px] w-24 animate-pulse rounded bg-line" />
        : <p className="text-[22px] leading-none text-ink">{value}</p>}
      <p className="text-[11px] text-ink-muted">{label}</p>
    </Card>
  )
}
