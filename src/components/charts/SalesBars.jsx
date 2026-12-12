import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import ChartTooltip from './ChartTooltip'
import { money, moneyCompact } from '../../lib/format'

// Monthly bars with gridlines and a compact Y axis: past months light blue, the latest month solid blue.
export default function SalesBars({ data, height = 140 }) {
  const rows = data.map((d) => ({ month: d.month, label: new Date(d.month + 'T00:00:00').toLocaleString('en-US', { month: 'short' }), sales: Number(d.net_sales) }))
  return (
    <div style={{ height }} role="img" aria-label="Monthly net sales bar chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="3 4" />
          <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#94a3b8' }} tickMargin={6} />
          <YAxis axisLine={false} tickLine={false} width={44} tick={{ fontSize: 10, fill: '#94a3b8' }} tickFormatter={moneyCompact} allowDecimals={false} />
          <Tooltip cursor={{ fill: 'rgba(36,99,235,0.06)' }} content={<ChartTooltip name="Net sales" format={(v) => money(v)} />} />
          <Bar dataKey="sales" radius={[6, 6, 0, 0]} maxBarSize={36} animationDuration={600}>
            {rows.map((_, i) => <Cell key={i} fill={i === rows.length - 1 ? '#2463eb' : '#bfd4fb'} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
