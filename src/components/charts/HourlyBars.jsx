import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis } from 'recharts'

// Transactions per 2-hour block; the current block is green (as in Figma).
export default function HourlyBars({ data, height = 150 }) {
  return (
    <div style={{ height }} role="img" aria-label="Transactions today by hour">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
          <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#94a3b8' }} />
          <Tooltip cursor={{ fill: 'transparent' }} formatter={(v) => [v, 'Transactions']} contentStyle={{ borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12 }} />
          <Bar dataKey="count" radius={[4, 4, 0, 0]}>{data.map((d, i) => <Cell key={i} fill={d.current ? '#18845b' : '#dbeafe'} />)}</Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
