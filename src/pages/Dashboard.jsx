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
import { isValidRange, presetRange, formatRange, previousRange, localISO } from '../lib/dates'
import { useSettings } from '../context/SettingsContext'
import { bucketHours, greeting, withShares } from '../lib/dashboardData'
import { isNegativeChange, money, moneyCompact, num, pctChange, timeAgo } from '../lib/format'
import { ORG_COLORS } from '../lib/theme'
import { org1Api } from '../lib/org1Api'
import { toCsv, downloadCsv } from '../lib/csv'

const ORG1_ID = '11111111-1111-4111-8111-111111111111'

function rowsFrom(response) {
  return Array.isArray(response?.data) ? response.data : []
}

function firstDayOfMonthOffset(offset, today = new Date()) {
  const date = new Date(today.getFullYear(), today.getMonth() - offset, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`
}

function monthLabel(date) {
  return new Intl.DateTimeFormat('en-US', { month: 'short' }).format(date)
}

// Dashboard metrics use the authenticated Organization 1 API. Only the
// organization directory/count remains in the Super Admin project.
function Panel({ loading, error, onRetry, children, className = '' }) {
  if (loading) return <div className={className}><Spinner /></div>
  if (error) return <div className={className}><ErrorState message={error} onRetry={onRetry} /></div>
  return children
}

export default function Dashboard() {
  const toast = useToast()
  const { profile } = useAuth()
  const { settings } = useSettings()
  const [range, setRange] = useState(() => presetRange('month'))
  const [org, setOrg] = useState('all')
  const ok = isValidRange(range)
  const today = localISO()
  const monthlyFrom = firstDayOfMonthOffset(7)
  const prior = previousRange(range)
  const dep = [range.from, range.to]
  const isOrg1Scope = org === 'all' || org === ORG1_ID

  const orgs = useQuery(async () => unwrap(await supabase.from('organizations').select('id,name,is_active').order('name')), [])
  const overview = useQuery(async () => org1Api('overview'), [])
  const period = useQuery(async () => ok ? org1Api('transaction-kpis', { from: range.from, to: range.to }) : null, dep)
  const previousPeriod = useQuery(async () => ok ? org1Api('transaction-kpis', { from: prior.from, to: prior.to }) : null, [prior.from, prior.to])
  const monthlyTransactions = useQuery(async () => org1Api('dashboard-transactions', { from: monthlyFrom, to: today }), [monthlyFrom, today])
  const todayTransactions = useQuery(async () => org1Api('dashboard-transactions', { from: today, to: today }), [today])
  const recentTransactions = useQuery(async () => org1Api('dashboard-transactions', { limit: 5 }), [])

  const organizationName = overview.data?.organizationName || 'P Retail Co. - Electronics'
  const organizationOptions = useMemo(() => {
    const list = orgs.data ?? []
    if (list.some((item) => item.id === ORG1_ID)) {
      return list.map((item) => item.id === ORG1_ID ? { ...item, name: organizationName } : item)
    }
    return [{ id: ORG1_ID, name: organizationName, is_active: true }, ...list]
  }, [orgs.data, organizationName])
  const orgName = useMemo(() => Object.fromEntries(organizationOptions.map((item) => [item.id, item.name])), [organizationOptions])
  const scopeName = org === 'all' ? 'P Retail Company' : orgName[org] ?? 'this organization'
  const first = (profile?.full_name || '').split(' ')[0]

  const orgData = isOrg1Scope ? overview.data : null
  const periodData = isOrg1Scope ? period.data : null
  const previousData = isOrg1Scope ? previousPeriod.data : null
  const units = Number(orgData?.inventoryUnits ?? 0)
  const lowStock = Number(orgData?.lowStock ?? 0)
  const outOfStock = Number(orgData?.outOfStock ?? 0)
  const alerts = lowStock + outOfStock
  const salesChange = periodData && previousData ? pctChange(periodData.completed_amount, previousData.completed_amount) : null
  const txnChange = periodData && previousData ? pctChange(periodData.total_count, previousData.total_count) : null
  const newBadge = (n) => (n > 0 ? `+${n} new` : undefined)

  const monthlyRows = useMemo(() => {
    if (!isOrg1Scope || !monthlyTransactions.data) return []
    const monthlyMap = new Map()
    for (const transaction of rowsFrom(monthlyTransactions.data)) {
      if (transaction.status !== 'completed') continue
      const monthKey = String(transaction.transaction_date || '').slice(0, 7)
      if (!/^\d{4}-\d{2}$/.test(monthKey)) continue
      monthlyMap.set(monthKey, (monthlyMap.get(monthKey) || 0) + Number(transaction.total_amount ?? 0))
    }
    return Array.from({ length: 8 }, (_, index) => {
      const date = new Date()
      date.setDate(1)
      date.setMonth(date.getMonth() - (7 - index))
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
      return { month: `${key}-01`, net_sales: monthlyMap.get(key) || 0 }
    })
  }, [isOrg1Scope, monthlyTransactions.data])

  const currentMonth = monthlyRows.at(-1)
  const previousMonth = monthlyRows.at(-2)
  const monthDiff = currentMonth && previousMonth ? Number(currentMonth.net_sales) - Number(previousMonth.net_sales) : null
  const previousMonthName = previousMonth ? monthLabel(new Date(`${previousMonth.month}T00:00:00`)) : ''
  const currentMonthName = currentMonth ? new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date(`${currentMonth.month}T00:00:00`)) : ''

  const salesByOrganization = useMemo(() => {
    if (!isOrg1Scope || !periodData) return []
    return [{
      organization_id: ORG1_ID,
      organization_name: organizationName,
      net_sales: Number(periodData.completed_amount ?? 0),
      txn_count: Number(periodData.completed_count ?? 0),
      product_count: Number(orgData?.productsCount ?? 0),
      inventory_units: Number(orgData?.inventoryUnits ?? 0),
    }]
  }, [isOrg1Scope, periodData, organizationName, orgData])
  const sharesRows = withShares(salesByOrganization)

  const hourlyRows = useMemo(() => {
    const counts = new Array(24).fill(0)
    for (const transaction of rowsFrom(todayTransactions.data)) {
      const date = new Date(transaction.transaction_date)
      if (!Number.isNaN(date.getTime())) counts[date.getHours()] += 1
    }
    return counts.map((count, hour) => ({ hour, txn_count: count }))
  }, [todayTransactions.data])
  const recentRows = rowsFrom(recentTransactions.data)
  const topProducts = Array.isArray(orgData?.topProducts) ? orgData.topProducts : []

  const exportSummary = () => {
    if (!ok || !orgData || !periodData) return toast.error('Nothing to export yet', 'Wait for the dashboard to finish loading.')
    const kv = [
      ['Scope', org === 'all' ? 'Organization 1 live data' : scopeName],
      ['Period', formatRange(range)],
      ['Organizations', orgs.data?.length ?? 0],
      ['Products', orgData.productsCount],
      ['Staff', orgData.staffCount],
      ['Customers', orgData.customersCount],
      ['Transactions', periodData.total_count],
      ['Completed transactions', periodData.completed_count],
      ['Net sales', periodData.completed_amount],
      ['Inventory units', orgData.inventoryUnits],
      ['Low-stock inventory rows', orgData.lowStock],
      ['Out-of-stock inventory rows', orgData.outOfStock],
    ]
    const parts = [toCsv(kv, [{ header: 'Metric', value: (row) => row[0] }, { header: 'Value', value: (row) => row[1] }])]
    if (topProducts.length) parts.push(toCsv(topProducts, [
      { header: 'Top product', value: (row) => row.product_name },
      { header: 'Units sold', value: (row) => row.units },
      { header: 'Revenue', value: (row) => row.revenue },
    ]))
    downloadCsv(`dashboard-summary-${range.from}-to-${range.to}.csv`, parts.join('\r\n\r\n'))
    void supabase.rpc('log_activity', { p_action: 'Exported dashboard summary', p_module: 'Reports' })
      .then(({ error }) => { if (error) console.warn('Dashboard export activity was not logged:', error.message) })
    toast.success('Summary exported', 'Opens in Excel or any spreadsheet app.')
  }

  const overviewError = isOrg1Scope ? overview.error : null
  const periodError = isOrg1Scope ? period.error : null
  const showOrgNotice = org !== 'all' && org !== ORG1_ID

  return (
    <>
      <PageHeader crumb="Dashboard / Overview" title={`${greeting()}${first ? `, ${first}` : ''}`}
        description={org === 'all'
          ? `Organization 1 live operating data for ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}. Other organization databases are not connected to this overview yet.`
          : `${scopeName} · ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`}
        actions={<>
          <div className="w-56"><Select aria-label="Organization" value={org} onChange={(e) => setOrg(e.target.value)}>
            <option value="all">All organizations</option>
            {organizationOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select></div>
          <DateRangePicker value={range} onChange={setRange} />
          <Button variant="primary" icon={Download} onClick={exportSummary}>Export summary</Button>
        </>} />

      {!ok && <p role="alert" className="text-[12px] text-danger">Choose a valid date range to see the numbers.</p>}
      {overviewError && <ErrorState message={overviewError} onRetry={overview.reload} />}
      {periodError && <ErrorState message={periodError} onRetry={period.reload} />}
      {showOrgNotice && <div role="status" className="mb-3 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-[12px] text-ink-2">This organization is listed in the Super Admin directory, but its database is not connected to the dashboard yet. Organization 1 is the currently connected live data source.</div>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={Building2} label="Organizations" loading={orgs.loading} value={num(orgs.data?.length)} badge={orgs.data ? `${orgs.data.filter((item) => item.is_active).length} active` : undefined} />
        <StatCard icon={Package} tone="violet" label="Products" loading={overview.loading} value={isOrg1Scope ? num(orgData?.productsCount) : '—'} />
        <StatCard icon={Users} tone="green" label="Staff" loading={overview.loading} value={isOrg1Scope ? num(orgData?.staffCount) : '—'} />
        <StatCard icon={ContactRound} label="Customers" loading={overview.loading} value={isOrg1Scope ? num(orgData?.customersCount) : '—'} />
        <StatCard icon={CreditCard} tone="green" label="Transactions" loading={period.loading} value={isOrg1Scope ? num(periodData?.total_count) : '—'} badge={txnChange ?? undefined} badgeTone={isNegativeChange(txnChange) ? 'danger' : 'success'} />
        <StatCard icon={Boxes} tone="amber" label="Inventory items" loading={overview.loading} value={isOrg1Scope ? num(units) : '—'} badge={orgData && units ? `${((Number(orgData.healthyUnits || 0) / units) * 100).toFixed(1)}% healthy` : undefined} />
        <StatCard icon={BadgeDollarSign} label="Net sales" loading={period.loading} value={isOrg1Scope ? moneyCompact(periodData?.completed_amount) : '—'} badge={salesChange ?? undefined} badgeTone={isNegativeChange(salesChange) ? 'danger' : 'success'} />
        <Link to="/inventory" className="block rounded-card focus-visible:outline-brand">
          <Card className="flex h-full flex-col gap-2.5 p-4 transition-colors hover:bg-surface">
            <div className="flex items-start justify-between"><span className="text-[11px] text-ink-muted">Stock alerts</span>
              {orgData && isOrg1Scope && <Badge tone={alerts ? 'warning' : 'success'}>{alerts ? 'Needs attention' : 'All healthy'}</Badge>}</div>
            {overview.loading ? <div className="h-[26px] w-16 animate-pulse rounded bg-line" /> : <p className="text-[22px] leading-none text-ink">{isOrg1Scope ? num(alerts) : '—'}</p>}
            <p className="flex items-center gap-1 text-[11px] text-ink-muted"><TriangleAlert size={12} /> {isOrg1Scope ? `${num(lowStock)} low · ${num(outOfStock)} out of stock` : 'No connected data source'}</p>
          </Card>
        </Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card className="flex flex-col gap-3 p-[18px]">
          <CardHeader title="Monthly sales" subtitle="Completed sales · last 8 months"
            action={monthDiff !== null && <Badge tone={monthDiff >= 0 ? 'success' : 'danger'}>{monthDiff >= 0 ? '+' : '−'}{moneyCompact(Math.abs(monthDiff))} vs {previousMonthName}</Badge>} />
          <Panel loading={isOrg1Scope && (monthlyTransactions.loading || overview.loading)} error={isOrg1Scope ? monthlyTransactions.error : null} onRetry={monthlyTransactions.reload}>
            {!isOrg1Scope ? <p className="py-8 text-center text-[12px] text-ink-muted">This organization’s database is not connected to the dashboard yet.</p> : <>
              <div><p className="text-[26px] leading-tight text-ink">{money(currentMonth?.net_sales ?? 0)}</p><p className="text-[11px] text-ink-muted">{currentMonthName || 'Current month'} total</p></div>
              <SalesBars data={monthlyRows} height={160} />
            </>}
          </Panel>
        </Card>
        <Card className="flex flex-col gap-3 p-[18px]">
          <CardHeader title="Sales by organization" subtitle="Share of connected Organization 1 sales" />
          <Panel loading={isOrg1Scope && period.loading} error={isOrg1Scope ? period.error : null} onRetry={period.reload}>
            {!isOrg1Scope ? <p className="py-8 text-center text-[12px] text-ink-muted">This organization’s database is not connected to the dashboard yet.</p> : sharesRows.every((row) => Number(row.net_sales) === 0) ? <p className="py-8 text-center text-[12px] text-ink-muted">No completed sales in this period.</p> : (
              <div className="flex items-center gap-4">
                <OrgDonut data={sharesRows} centerLabel={moneyCompact(sharesRows.reduce((sum, row) => sum + Number(row.net_sales), 0))} />
                <ul className="flex-1 space-y-2 text-[11px]">{sharesRows.map((row, index) => (
                  <li key={row.organization_id} className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 text-ink-2"><span className="h-2 w-2 rounded-full" style={{ background: ORG_COLORS[index % ORG_COLORS.length] }} />{row.organization_name}</span><b className="text-ink">{Math.round(row.share)}%</b></li>))}</ul>
              </div>)}
          </Panel>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="flex flex-col gap-4 p-[18px]">
          <CardHeader title="Inventory status" subtitle={`${isOrg1Scope ? num(units) : '—'} units monitored`} />
          <ProgressRow label="Healthy (units)" value={isOrg1Scope ? num(orgData?.healthyUnits) : '—'} pct={units ? (Number(orgData?.healthyUnits ?? 0) / units) * 100 : 0} color="#18845b" />
          <ProgressRow label="Low stock (units)" value={isOrg1Scope ? num(orgData?.lowStockUnits) : '—'} pct={units ? (Number(orgData?.lowStockUnits ?? 0) / units) * 100 : 0} color="#b76a13" />
          <ProgressRow label="Out of stock (products)" value={isOrg1Scope ? num(outOfStock) : '—'} pct={orgData?.productsCount ? (outOfStock / Number(orgData.productsCount)) * 100 : 0} color="#c53d4d" />
        </Card>
        <Card className="flex flex-col gap-3 p-[18px]">
          <Panel loading={isOrg1Scope && todayTransactions.loading} error={isOrg1Scope ? todayTransactions.error : null} onRetry={todayTransactions.reload}>
            {!isOrg1Scope ? <p className="py-8 text-center text-[12px] text-ink-muted">This organization’s database is not connected to the dashboard yet.</p> : <>
              <CardHeader title="Transaction activity" subtitle={`Today · ${num(rowsFrom(todayTransactions.data).length)} transactions`} />
              <HourlyBars data={bucketHours(hourlyRows, new Date().getHours())} />
            </>}
          </Panel>
        </Card>
        <Card className="flex flex-col gap-3 p-[18px]">
          <CardHeader title="Top-selling products" subtitle="Ranked by recorded lifetime revenue" />
          <Panel loading={isOrg1Scope && overview.loading} error={isOrg1Scope ? overview.error : null} onRetry={overview.reload}>
            {!isOrg1Scope ? <p className="py-6 text-center text-[12px] text-ink-muted">This organization’s database is not connected to the dashboard yet.</p> : topProducts.length === 0 ? <p className="py-6 text-center text-[12px] text-ink-muted">No product sales found in the analytics table.</p> : (
              <ol className="space-y-2.5">{topProducts.slice(0, 4).map((product, index) => (
                <li key={product.product_key} className="flex items-center justify-between gap-2 text-[12px]"><span className="flex min-w-0 items-center gap-2.5"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-brand-wash text-[11px] text-brand">{index + 1}</span><span className="truncate text-ink-2">{product.product_name}</span></span><b className="text-ink">{moneyCompact(product.revenue)}</b></li>))}</ol>)}
          </Panel>
        </Card>
      </div>

      <section aria-labelledby="orgperf">
        <h2 id="orgperf" className="text-[15px] font-bold text-ink">Organization performance</h2>
        <p className="mb-3 text-[11px] text-ink-muted">Performance shown for organizations with connected data sources</p>
        <Panel loading={period.loading || overview.loading} error={period.error || overview.error} onRetry={() => { period.reload(); overview.reload() }}>
          {sharesRows.length === 0 ? <p className="py-5 text-center text-[12px] text-ink-muted">No connected organization data for this selection.</p> : (
            <div className="grid gap-4 lg:grid-cols-3">{sharesRows.map((row, index) => (
              <Link key={row.organization_id} to={`/organizations/${row.organization_id}`} className="block rounded-card focus-visible:outline-brand">
                <Card className="flex h-full flex-col gap-3 p-4 transition-colors hover:bg-surface">
                  <div className="flex items-center justify-between"><h3 className="text-[14px] font-bold text-ink">{row.organization_name}</h3><Badge tone="success">Connected</Badge></div>
                  <dl className="grid grid-cols-4 gap-2 text-[10px] text-ink-muted">
                    {[['Products', num(row.product_count)], ['Sales', moneyCompact(row.net_sales)], ['Inventory', num(row.inventory_units)], ['Txns', num(row.txn_count)]].map(([key, value]) => (
                      <div key={key}><dd className="text-[13px] font-bold text-ink">{value}</dd><dt>{key}</dt></div>))}
                  </dl>
                  <ProgressRow label="Share of connected sales" value={`${Math.round(row.share)}%`} pct={row.share} color={ORG_COLORS[index % ORG_COLORS.length]} />
                </Card>
              </Link>))}</div>)}
        </Panel>
      </section>

      <Card className="p-[18px]">
        <CardHeader title="Recent activity" subtitle="Latest Organization 1 sales transactions" action={<Link to="/transactions" className="flex items-center gap-1 text-[11px] text-brand hover:underline">Open transactions <ArrowRight size={12} /></Link>} />
        <Panel loading={isOrg1Scope && recentTransactions.loading} error={isOrg1Scope ? recentTransactions.error : null} onRetry={recentTransactions.reload}>
          {!isOrg1Scope ? <p className="py-6 text-center text-[12px] text-ink-muted">This organization’s database is not connected to the dashboard yet.</p> : recentRows.length === 0 ? <p className="py-6 text-center text-[12px] text-ink-muted">No transactions recorded yet.</p> : (
            <ul className="mt-2 divide-y divide-line">{recentRows.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-[12px] text-ink">{row.transaction_no || row.txn_code || 'Sales transaction'}</p><p className="text-[10px] text-ink-muted">{money(row.total_amount ?? row.total)} · {row.status || '—'}</p></div>
                <Badge tone="info" className="shrink-0">{timeAgo(row.transaction_date || row.occurred_at)}</Badge></li>))}</ul>)}
        </Panel>
      </Card>
    </>
  )
}
