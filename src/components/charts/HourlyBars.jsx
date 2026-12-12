import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import ChartTooltip from './ChartTooltip'

// Transactions per 2-hour block. The current block is green, the busiest block is a deeper blue.
export default function HourlyBars({ data, height = 160 }) {
  const peak = Math.max(0, ...data.map((d) => d.count))
  return (
    <div style={{ height }} role="img" aria-label="Transactions today by hour">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="3 4" />
          <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#94a3b8' }} tickMargin={6} />
          <YAxis axisLine={false} tickLine={false} width={26} tick={{ fontSize: 10, fill: '#94a3b8' }} allowDecimals={false} />
          <Tooltip cursor={{ fill: 'rgba(36,99,235,0.06)' }} content={<ChartTooltip name="Transactions" title={(row) => row && `${row.label} block${row.current ? ' · now' : ''}`} />} />
          <Bar dataKey="count" radius={[5, 5, 0, 0]} maxBarSize={24} animationDuration={600}>
            {data.map((d, i) => <Cell key={i} fill={d.current ? '#18845b' : peak > 0 && d.count === peak ? '#2463eb' : '#bfd4fb'} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
