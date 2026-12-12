import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import ChartTooltip from './ChartTooltip'
import { money, moneyCompact } from '../../lib/format'

// Monthly bars with gridlines and a compact Y axis: past months light blue, the latest month solid blue.
export default function SalesBars({ data, height = 140 }) {
  const showYear = data.length > 12
  const rows = data.map((d) => ({ month: d.month, label: new Date(d.month + 'T00:00:00').toLocaleString('en-US', showYear ? { month: 'short', year: '2-digit' } : { month: 'short' }), sales: Number(d.net_sales) }))
  const tickInterval = rows.length > 48 ? 4 : rows.length > 24 ? 2 : 0
  return (
    <div style={{ height }} role="img" aria-label="Monthly net sales bar chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 4" />
          <XAxis dataKey="label" interval={tickInterval} minTickGap={12} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: 'var(--chart-axis)' }} tickMargin={6} />
          <YAxis axisLine={false} tickLine={false} width={44} tick={{ fontSize: 10, fill: 'var(--chart-axis)' }} tickFormatter={moneyCompact} allowDecimals={false} />
          <Tooltip cursor={{ fill: 'rgb(var(--brand) / .08)' }} content={<ChartTooltip name="Net sales" format={(v) => money(v)} />} />
          <Bar dataKey="sales" radius={[6, 6, 0, 0]} maxBarSize={36} animationDuration={600}>
            {rows.map((_, i) => <Cell key={i} fill={i === rows.length - 1 ? 'var(--chart-brand)' : 'var(--chart-fill)'} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
