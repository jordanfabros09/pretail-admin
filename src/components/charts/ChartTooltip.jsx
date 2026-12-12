// Shared hover card for every chart: title row, then one line per series.
export default function ChartTooltip({ active, payload, label, title, format = (v) => v, name }) {
  if (!active || !payload?.length) return null
  const heading = typeof title === 'function' ? title(payload[0]?.payload, label) : title ?? label
  return (
    <div className="min-w-[120px] rounded-lg border border-line bg-white px-3 py-2 text-[11px] shadow-modal">
      {heading && <p className="mb-1 font-semibold text-ink">{heading}</p>}
      {payload.map((p) => (
        <p key={p.dataKey} className="flex items-center justify-between gap-4 text-ink-2">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: p.color || p.payload?.fill || p.stroke }} />{name ?? p.name}
          </span>
          <b className="text-ink">{format(p.value, p.payload)}</b>
        </p>
      ))}
    </div>
  )
}
