import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { ORG_COLORS } from '../../lib/theme'
import ChartTooltip from './ChartTooltip'
import { money } from '../../lib/format'

// Donut chart with the total in the middle; hovering a slice shows the organization's sales.
export default function OrgDonut({ data, centerLabel, caption = 'Total sales' }) {
  const rows = data.map((d, i) => ({ ...d, color: ORG_COLORS[i % ORG_COLORS.length] })).filter((d) => Number(d.net_sales) > 0)
  return (
    <div className="relative h-[156px] w-[156px] shrink-0" role="img" aria-label="Share of consolidated sales by organization">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={rows.length ? rows : [{ organization_name: 'none', net_sales: 1 }]} dataKey="net_sales" nameKey="organization_name" innerRadius={52} outerRadius={74}
            paddingAngle={rows.length > 1 ? 3 : 0} cornerRadius={rows.length > 1 ? 5 : 0} stroke="none" startAngle={90} endAngle={-270} animationDuration={700}>
            {(rows.length ? rows : [{}]).map((row, i) => <Cell key={i} fill={rows.length ? row.color : 'var(--chart-grid)'} />)}
          </Pie>
          {rows.length > 0 && <Tooltip content={<ChartTooltip title={(row) => row?.organization_name} name="Sales" format={(v) => money(v)} />} />}
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center leading-tight">
        <span className="text-[16px] font-bold text-ink">{centerLabel}</span>
        <span className="text-[10px] text-ink-muted">{caption}</span>
      </div>
    </div>
  )
}
