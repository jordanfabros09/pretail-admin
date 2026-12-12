import { num } from '../../lib/format'

// One stacked bar showing how inventory units split between healthy, low and out of stock.
const SEGMENTS = [
  { key: 'healthy', label: 'Healthy', color: 'var(--success)' },
  { key: 'low', label: 'Low stock', color: 'var(--warning)' },
  { key: 'out', label: 'Out of stock', color: 'var(--danger)' },
]

export default function StockHealth({ healthy = 0, low = 0, out = 0, outUnit = 'products' }) {
  const values = { healthy: Number(healthy), low: Number(low), out: Number(out) }
  // Out-of-stock is counted in products (it has no units), so it is shown as a legend entry, not in the bar.
  const unitsTotal = values.healthy + values.low
  return (
    <div className="flex flex-col gap-3" role="img" aria-label={`Inventory: ${num(values.healthy)} healthy units, ${num(values.low)} low-stock units, ${num(values.out)} products out of stock`}>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-line">
        {unitsTotal > 0 && SEGMENTS.slice(0, 2).map((s) => (
          <div key={s.key} className="h-full transition-all duration-700 first:rounded-l-full last:rounded-r-full" style={{ width: `${(values[s.key] / unitsTotal) * 100}%`, background: s.color }} />
        ))}
      </div>
      <ul className="grid grid-cols-3 gap-2">
        {SEGMENTS.map((s) => (
          <li key={s.key} className="rounded-lg bg-surface px-2.5 py-2">
            <p className="flex items-center gap-1.5 text-[10px] text-ink-muted"><span className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.label}</p>
            <p className="mt-0.5 text-[15px] font-bold text-ink">{num(values[s.key])}</p>
            <p className="text-[9px] text-ink-faint">{s.key === 'out' ? outUnit : unitsTotal ? `${((values[s.key] / unitsTotal) * 100).toFixed(1)}% of units` : 'units'}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}
