import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import ChartTooltip from './ChartTooltip'
import { money, moneyCompact } from '../../lib/format'

const monthShort = (d) => new Date(`${d}T00:00:00`).toLocaleString('en-US', { month: 'short' })
const monthLong = (d) => new Date(`${d}T00:00:00`).toLocaleString('en-US', { month: 'long', year: 'numeric' })
const monthYearShort = (d) => new Date(`${d}T00:00:00`).toLocaleString('en-US', { month: 'short', year: '2-digit' })

// Smooth gradient area for the monthly sales trend, with gridlines, a compact Y axis,
// a dashed average line and a highlighted latest month.
export default function SalesTrend({ data, height = 200 }) {
  const showYear = data.length > 12
  const rows = data.map((d) => ({ month: d.month, label: showYear ? monthYearShort(d.month) : monthShort(d.month), sales: Number(d.net_sales) }))
  const tickInterval = rows.length > 48 ? 4 : rows.length > 24 ? 2 : 0
  const average = rows.length ? rows.reduce((s, r) => s + r.sales, 0) / rows.length : 0
  const last = rows.length - 1
  return (
    <div style={{ height }} role="img" aria-label="Monthly net sales trend chart">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-brand)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--chart-brand)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 4" />
          <XAxis dataKey="label" interval={tickInterval} minTickGap={12} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: 'var(--chart-axis)' }} tickMargin={8} />
          <YAxis axisLine={false} tickLine={false} width={46} tick={{ fontSize: 10, fill: 'var(--chart-axis)' }} tickFormatter={moneyCompact} allowDecimals={false} />
          <Tooltip cursor={{ stroke: 'var(--chart-cursor)', strokeDasharray: '3 3' }} content={<ChartTooltip name="Net sales" title={(row) => row && monthLong(row.month)} format={(v) => money(v)} />} />
          {average > 0 && <ReferenceLine y={average} stroke="var(--chart-axis)" strokeDasharray="4 4" label={{ value: 'avg', position: 'insideTopRight', fontSize: 10, fill: 'var(--chart-axis)' }} />}
          <Area type="monotone" dataKey="sales" stroke="var(--chart-brand)" strokeWidth={2.5} fill="url(#salesFill)" animationDuration={700}
            dot={(p) => (p.index === last
              ? <circle key="last" cx={p.cx} cy={p.cy} r={5} fill="var(--chart-point)" stroke="var(--chart-brand)" strokeWidth={2.5} />
              : <circle key={p.index} cx={p.cx} cy={p.cy} r={2.5} fill="var(--chart-brand)" />)}
            activeDot={{ r: 5, fill: 'var(--chart-point)', stroke: 'var(--chart-brand)', strokeWidth: 2.5 }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
