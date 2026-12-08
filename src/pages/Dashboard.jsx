import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Building2, Package, Users, ContactRound, CreditCard, Boxes, BadgeDollarSign, Download, TriangleAlert, ArrowRight } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Card, { CardHeader } from '../components/ui/Card'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import StatCard from '../components/ui/StatCard'
import ProgressRow from '../components/ui/ProgressRow'
import { Select } from '../components/ui/Field'
import { ErrorState, Spinner } from '../components/ui/States'
import DateRangePicker from '../components/DateRangePicker'
import SalesBars from '../components/charts/SalesBars'
import OrgDonut from '../components/charts/OrgDonut'
import HourlyBars from '../components/charts/HourlyBars'
import { useToast } from '../components/ui/Toast'
import { useAuth } from '../context/AuthContext'
import useQuery from '../hooks/useQuery'
import { supabase } from '../lib/supabaseClient'
import { unwrap } from '../lib/db'
import { isValidRange, presetRange, formatRange, todayInTz } from '../lib/dates'
import { useSettings } from '../context/SettingsContext'
import { bucketHours, greeting, withShares } from '../lib/dashboardData'
import { isNegativeChange, money, moneyCompact, num, pctChange, timeAgo } from '../lib/format'
import { ORG_COLORS } from '../lib/theme'
import { toCsv, downloadCsv } from '../lib/csv'
import Org1LiveOverview from '../components/dashboard/Org1LiveOverview'

// Each card loads on its own: if one query fails, only that card shows an error.
function Panel({ q, children, className = '' }) {
  if (q.loading) return <div className={className}><Spinner /></div>
  if (q.error) return <div className={className}><ErrorState message={q.error} onRetry={q.reload} /></div>
  if (q.data == null) return null
  return children(q.data)
}

export default function Dashboard() {
  const toast = useToast()
  const { profile } = useAuth()
  const { settings } = useSettings()
  const [range, setRange] = useState(() => presetRange('month'))
  const [org, setOrg] = useState('all')
  const ok = isValidRange(range)
  const p_org = org === 'all' ? null : org
  const args = { p_org, p_from: range.from, p_to: range.to }
  const dep = [range.from, range.to, org]

  const orgs = useQuery(async () => unwrap(await supabase.from('organizations').select('id,name,is_active').order('name')), [])
  const summary = useQuery(async () => ok ? unwrap(await supabase.rpc('dashboard_summary', args)) : null, dep)
  const extras = useQuery(async () => ok ? unwrap(await supabase.rpc('dashboard_extras', args)) : null, dep)
  const monthly = useQuery(async () => unwrap(await supabase.rpc('monthly_sales', { p_org, p_months: 8 })), [org])
  const byOrg = useQuery(async () => ok ? unwrap(await supabase.rpc('sales_by_organization', { p_from: range.from, p_to: range.to })) : [], dep.slice(0, 2))
  const hourly = useQuery(async () => unwrap(await supabase.rpc('activity_by_hour', { p_day: todayInTz(settings.timezone), p_tz: settings.timezone, p_org })), [org, settings.timezone])
  const top = useQuery(async () => ok ? unwrap(await supabase.rpc('top_products', { p_from: range.from, p_to: range.to, p_org, p_limit: 4 })) : [], dep)
  const recent = useQuery(async () => unwrap(await supabase.from('activity_logs').select('id,action,module,organization_id,created_at').order('created_at', { ascending: false }).limit(5)), [])

  const s = summary.data; const x = extras.data
  const orgName = useMemo(() => Object.fromEntries((orgs.data ?? []).map((o) => [o.id, o.name])), [orgs.data])
  const scopeName = org === 'all' ? 'P Retail Company' : orgName[org] ?? 'this organization'
  const units = Number(s?.inventory_units ?? 0)
  const alerts = Number(s?.low_stock_products ?? 0) + Number(s?.out_of_stock_products ?? 0)
  const sharesRows = withShares(byOrg.data ?? [])
  const salesChange = s ? pctChange(s.net_sales, s.net_sales_prev) : null
  const txnChange = s ? pctChange(s.transactions, s.transactions_prev) : null
  const newBadge = (n) => (n > 0 ? `+${n} new` : undefined)
  const first = (profile?.full_name || '').split(' ')[0]

  const exportSummary = () => {
    if (!ok || !s) return toast.error('Nothing to export yet', 'Wait for the dashboard to finish loading.')
    const kv = [['Scope', scopeName], ['Period', formatRange(range)], ['Net sales', s.net_sales], ['Net sales (previous period)', s.net_sales_prev], ['Transactions', s.transactions],
      ['Transactions (previous period)', s.transactions_prev], ['Active products', s.products], ['Staff', s.staff], ['Customers', s.customers], ['Inventory units', s.inventory_units],
      ['Low-stock products', s.low_stock_products], ['Out-of-stock products', s.out_of_stock_products]]
    const parts = [toCsv(kv, [{ header: 'Metric', value: (r) => r[0] }, { header: 'Value', value: (r) => r[1] }])]
    if (byOrg.data) parts.push(toCsv(byOrg.data, [{ header: 'Organization', value: (r) => r.organization_name }, { header: 'Net sales', value: (r) => r.net_sales }, { header: 'Transactions', value: (r) => r.txn_count }, { header: 'Products', value: (r) => r.product_count }, { header: 'Inventory units', value: (r) => r.inventory_units }]))
    if (top.data) parts.push(toCsv(top.data, [{ header: 'Top product', value: (r) => r.product_name }, { header: 'Organization', value: (r) => r.organization_name }, { header: 'Units sold', value: (r) => r.units_sold }, { header: 'Revenue', value: (r) => r.revenue }]))
    downloadCsv(`dashboard-summary-${range.from}-to-${range.to}.csv`, parts.join('\r\n\r\n'))
    supabase.rpc('log_activity', { p_action: 'Exported dashboard summary', p_module: 'Reports' })
    toast.success('Summary exported', 'Opens in Excel or any spreadsheet app.')
  }

  const months = monthly.data
  const cur = months?.at(-1); const prev = months?.at(-2)
  const diff = cur && prev ? Number(cur.net_sales) - Number(prev.net_sales) : null
  const prevMonthName = prev ? new Date(prev.month + 'T00:00:00').toLocaleString('en-US', { month: 'short' }) : ''
  const curMonthName = cur ? new Date(cur.month + 'T00:00:00').toLocaleString('en-US', { month: 'long' }) : ''

  return (
    <>
      <PageHeader crumb="Dashboard / Overview" title={`${greeting()}${first ? `, ${first}` : ''}`}
        description={`Here’s the operating picture across ${scopeName} for ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.`}
        actions={<>
          <div className="w-48"><Select aria-label="Organization" value={org} onChange={(e) => setOrg(e.target.value)}><option value="all">All organizations</option>{orgs.data?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></div>
          <DateRangePicker value={range} onChange={setRange} />
          <Button variant="primary" icon={Download} onClick={exportSummary}>Export summary</Button>
        </>} />
      <Org1LiveOverview />
      {!ok && <p role="alert" className="text-[12px] text-danger">Choose a valid date range to see the numbers.</p>}
      {summary.error && <ErrorState message={summary.error} onRetry={summary.reload} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={Building2} label="Organizations" loading={summary.loading} value={num(s?.organizations)} badge={s ? (s.active_organizations === s.organizations ? 'All active' : `${s.active_organizations} active`) : undefined} />
        <StatCard icon={Package} tone="violet" label="Products" loading={summary.loading} value={num(s?.products)} badge={newBadge(x?.new_products)} badgeTone="success" />
        <StatCard icon={Users} tone="green" label="Staff" loading={summary.loading} value={num(s?.staff)} badge={newBadge(x?.new_staff)} badgeTone="success" />
        <StatCard icon={ContactRound} label="Customers" loading={summary.loading} value={num(s?.customers)} badge={newBadge(x?.new_customers)} badgeTone="success" />
        <StatCard icon={CreditCard} tone="green" label="Transactions" loading={summary.loading} value={num(s?.transactions)} badge={txnChange ?? undefined} badgeTone={isNegativeChange(txnChange) ? 'danger' : 'success'} />
        <StatCard icon={Boxes} tone="amber" label="Inventory items" loading={summary.loading} value={num(units)} badge={s && units ? `${((s.healthy_units / units) * 100).toFixed(1)}% healthy` : undefined} />
        <StatCard icon={BadgeDollarSign} label="Net sales" loading={summary.loading} value={moneyCompact(s?.net_sales)} badge={salesChange ?? undefined} badgeTone={isNegativeChange(salesChange) ? 'danger' : 'success'} />
        <Link to="/inventory" className="block rounded-card focus-visible:outline-brand">
          <Card className="flex h-full flex-col gap-2.5 p-4 transition-colors hover:bg-surface">
            <div className="flex items-start justify-between"><span className="text-[11px] text-ink-muted">Stock alerts</span>
              {s && <Badge tone={alerts ? 'warning' : 'success'}>{alerts ? 'Needs attention' : 'All healthy'}</Badge>}</div>
            {summary.loading ? <div className="h-[26px] w-16 animate-pulse rounded bg-line" /> : <p className="text-[22px] leading-none text-ink">{num(alerts)}</p>}
            <p className="flex items-center gap-1 text-[11px] text-ink-muted"><TriangleAlert size={12} /> {num(s?.low_stock_products)} low · {num(s?.out_of_stock_products)} out of stock</p>
          </Card>
        </Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card className="flex flex-col gap-3 p-[18px]">
          <CardHeader title="Monthly sales" subtitle="Net sales · last 8 months"
            action={diff !== null && <Badge tone={diff >= 0 ? 'success' : 'danger'}>{diff >= 0 ? '+' : '−'}{moneyCompact(Math.abs(diff))} vs {prevMonthName}</Badge>} />
          <Panel q={monthly}>{(rows) => (<>
            <div><p className="text-[26px] leading-tight text-ink">{money(cur?.net_sales)}</p><p className="text-[11px] text-ink-muted">{curMonthName} total</p></div>
            <SalesBars data={rows} height={160} /></>)}</Panel>
        </Card>
        <Card className="flex flex-col gap-3 p-[18px]">
          <CardHeader title="Sales by organization" subtitle="Share of consolidated sales" />
          <Panel q={byOrg}>{(rows) => rows.every((r) => Number(r.net_sales) === 0) ? <p className="py-8 text-center text-[12px] text-ink-muted">No completed sales in this period.</p> : (
            <div className="flex items-center gap-4">
              <OrgDonut data={rows} centerLabel={moneyCompact(rows.reduce((a, r) => a + Number(r.net_sales), 0))} />
              <ul className="flex-1 space-y-2 text-[11px]">{sharesRows.map((r, i) => (
                <li key={r.organization_id} className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 text-ink-2"><span className="h-2 w-2 rounded-full" style={{ background: ORG_COLORS[i % ORG_COLORS.length] }} />{r.organization_name}</span><b className="text-ink">{Math.round(r.share)}%</b></li>))}</ul>
            </div>)}</Panel>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="flex flex-col gap-4 p-[18px]">
          <CardHeader title="Inventory status" subtitle={`${num(units)} units monitored`} />
          <ProgressRow label="Healthy (units)" value={num(s?.healthy_units)} pct={units ? (s?.healthy_units / units) * 100 : 0} color="#18845b" />
          <ProgressRow label="Low stock (units)" value={num(s?.low_stock_units)} pct={units ? (s?.low_stock_units / units) * 100 : 0} color="#b76a13" />
          <ProgressRow label="Out of stock (products)" value={num(s?.out_of_stock_products)} pct={s?.products ? (s.out_of_stock_products / s.products) * 100 : 0} color="#c53d4d" />
        </Card>
        <Card className="flex flex-col gap-3 p-[18px]">
          <Panel q={hourly}>{(rows) => (<>
            <CardHeader title="Transaction activity" subtitle={`Today · ${num(rows.reduce((a, r) => a + Number(r.txn_count), 0))} transactions`} />
            <HourlyBars data={bucketHours(rows)} /></>)}</Panel>
        </Card>
        <Card className="flex flex-col gap-3 p-[18px]">
          <CardHeader title="Top-selling products" subtitle="By revenue in the selected period" />
          <Panel q={top}>{(rows) => rows.length === 0 ? <p className="py-6 text-center text-[12px] text-ink-muted">No completed sales in this period.</p> : (
            <ol className="space-y-2.5">{rows.map((p, i) => (
              <li key={p.product_id} className="flex items-center justify-between gap-2 text-[12px]"><span className="flex min-w-0 items-center gap-2.5"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-brand-wash text-[11px] text-brand">{i + 1}</span><span className="truncate text-ink-2">{p.product_name}</span></span><b className="text-ink">{moneyCompact(p.revenue)}</b></li>))}</ol>)}</Panel>
        </Card>
      </div>

      <section aria-labelledby="orgperf">
        <h2 id="orgperf" className="text-[15px] font-bold text-ink">Organization performance</h2>
        <p className="mb-3 text-[11px] text-ink-muted">Select an organization to open its workspace</p>
        <Panel q={byOrg}>{() => (
          <div className="grid gap-4 lg:grid-cols-3">{sharesRows.filter((r) => org === 'all' || r.organization_id === org).map((r, i) => {
            const isActive = orgs.data?.find((o) => o.id === r.organization_id)?.is_active !== false
            return (
              <Link key={r.organization_id} to={`/organizations/${r.organization_id}`} className="block rounded-card focus-visible:outline-brand">
                <Card className="flex h-full flex-col gap-3 p-4 transition-colors hover:bg-surface">
                  <div className="flex items-center justify-between"><h3 className="text-[14px] font-bold text-ink">{r.organization_name}</h3><Badge tone={isActive ? 'success' : 'neutral'}>{isActive ? 'Active' : 'Inactive'}</Badge></div>
                  <dl className="grid grid-cols-4 gap-2 text-[10px] text-ink-muted">
                    {[['Products', num(r.product_count)], ['Sales', moneyCompact(r.net_sales)], ['Inventory', num(r.inventory_units)], ['Txns', num(r.txn_count)]].map(([k, v]) => (
                      <div key={k}><dd className="text-[13px] font-bold text-ink">{v}</dd><dt>{k}</dt></div>))}
                  </dl>
                  <ProgressRow label="Sales share" value={`${Math.round(r.share)}%`} pct={r.share} color={ORG_COLORS[i % ORG_COLORS.length]} />
                </Card>
              </Link>)
          })}</div>)}</Panel>
      </section>

      <Card className="p-[18px]">
        <CardHeader title="Recent activity" subtitle="Latest events across all modules" action={<Link to="/logs" className="flex items-center gap-1 text-[11px] text-brand hover:underline">Open audit log <ArrowRight size={12} /></Link>} />
        <Panel q={recent}>{(rows) => rows.length === 0 ? <p className="py-6 text-center text-[12px] text-ink-muted">No activity recorded yet.</p> : (
          <ul className="mt-2 divide-y divide-line">{rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-[12px] text-ink">{r.action}</p><p className="text-[10px] text-ink-muted">{r.module}</p></div>
              <Badge tone="info" className="shrink-0">{r.organization_id ? `${orgName[r.organization_id] ?? 'Organization'} · ` : ''}{timeAgo(r.created_at)}</Badge></li>))}</ul>)}</Panel>
      </Card>
    </>
  )
}
