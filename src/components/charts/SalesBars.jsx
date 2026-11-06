import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import { money } from '../../lib/format'

// Monthly bars: past months light blue, the latest month solid blue (as in Figma).
export default function SalesBars({ data, height = 140 }) {
  const rows = data.map((d) => ({ label: new Date(d.month + 'T00:00:00').toLocaleString('en-US', { month: 'short' }), sales: Number(d.net_sales) }))
  return (
    <div style={{ height }} role="img" aria-label="Monthly net sales bar chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
          <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#94a3b8' }} />
          <Tooltip cursor={{ fill: 'transparent' }} formatter={(v) => [money(v), 'Net sales']}
            contentStyle={{ borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12 }} />
          <Bar dataKey="sales" radius={[4, 4, 0, 0]}>
            {rows.map((_, i) => <Cell key={i} fill={i === rows.length - 1 ? '#2463eb' : '#dbeafe'} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
