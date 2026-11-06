import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts'
import { ORG_COLORS } from '../../lib/theme'

// Donut chart with the total in the middle.
export default function OrgDonut({ data, centerLabel }) {
  const rows = data.filter((d) => Number(d.net_sales) > 0)
  return (
    <div className="relative h-[130px] w-[130px] shrink-0" role="img" aria-label="Share of consolidated sales by organization">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={rows.length ? rows : [{ organization_name: 'none', net_sales: 1 }]} dataKey="net_sales" innerRadius={42} outerRadius={62} paddingAngle={rows.length > 1 ? 2 : 0} stroke="none">
            {(rows.length ? rows : [{}]).map((_, i) => <Cell key={i} fill={rows.length ? ORG_COLORS[data.findIndex((d) => d === rows[i]) % ORG_COLORS.length] : '#e2e8f0'} />)}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[14px] text-ink">{centerLabel}</div>
    </div>
  )
}
