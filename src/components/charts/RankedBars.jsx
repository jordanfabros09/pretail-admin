import { moneyCompact } from '../../lib/format'

// Horizontal ranking bars (top products): each bar is scaled against the best seller.
export default function RankedBars({ items, color = 'var(--chart-brand)' }) {
  const max = Math.max(1, ...items.map((i) => Number(i.value)))
  return (
    <ol className="space-y-3">
      {items.map((item, index) => (
        <li key={item.key} className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="flex min-w-0 items-center gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-brand-wash text-[10px] font-bold text-brand">{index + 1}</span>
              <span className="min-w-0"><span className="block truncate text-ink-2">{item.label}</span>{item.sub && <span className="block truncate text-[10px] text-ink-muted">{item.sub}</span>}</span>
            </span>
            <b className="shrink-0 text-ink">{moneyCompact(item.value)}</b>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-line" role="presentation">
            <div className="h-full rounded-full transition-all duration-700" style={{ width: `${(Number(item.value) / max) * 100}%`, background: color, opacity: 1 - index * 0.14 }} />
          </div>
        </li>
      ))}
    </ol>
  )
}
