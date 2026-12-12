// Label + value with a coloured bar underneath (inventory position / stock health).
export default function ProgressRow({ label, value, pct, color = 'var(--chart-brand)' }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between text-[11px]"><span className="text-ink-2">{label}</span><span className="font-semibold text-ink tabular-nums">{value}</span></div>
      <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }} />
      </div>
    </div>
  )
}
