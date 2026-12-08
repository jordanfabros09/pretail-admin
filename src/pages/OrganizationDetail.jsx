import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChevronRight, Pencil, FileText, Package, Users, ContactRound, BadgeDollarSign, ArrowRight, Cpu, Shirt, Armchair, Building2 } from 'lucide-react'
import Card, { CardHeader } from '../components/ui/Card'
import Button from '../components/ui/Button'
import Badge from '../components/ui/Badge'
import StatCard from '../components/ui/StatCard'
import Tabs from '../components/ui/Tabs'
import DataTable from '../components/ui/DataTable'
import ProgressRow from '../components/ui/ProgressRow'
import { ActiveBadge, StockBadge } from '../components/ui/Badges'
import { ErrorState, Spinner } from '../components/ui/States'
import SalesBars from '../components/charts/SalesBars'
import OrgFormModal from '../components/OrgFormModal'
import { useToast } from '../components/ui/Toast'
import useQuery from '../hooks/useQuery'
import { supabase } from '../lib/supabaseClient'
import { unwrap } from '../lib/db'
import { toCsv, downloadCsv } from '../lib/csv'
import { formatDate, formatShortDateTime, money, moneyCompact, num, ROLE_LABELS } from '../lib/format'

const TABS = ['Overview', 'Products', 'Staff', 'Customers', 'Transactions', 'Inventory', 'Reports']
const ICONS = { EL: Cpu, CL: Shirt, FU: Armchair }
const yearStart = () => `${new Date().getFullYear()}-01-01`
const today = () => new Date().toISOString().slice(0, 10)

export default function OrganizationDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const [tab, setTab] = useState('Overview')
  const [editing, setEditing] = useState(false)

  const org = useQuery(async () => unwrap(await supabase.from('v_organizations').select('*').eq('id', id).maybeSingle()), [id])
  const summary = useQuery(async () => unwrap(await supabase.rpc('dashboard_summary', { p_org: id, p_from: yearStart(), p_to: today() })), [id])

  if (org.loading) return <Spinner />
  if (org.error) return <ErrorState message={org.error} onRetry={org.reload} />
  if (!org.data) return <ErrorState message="This organization doesn’t exist." onRetry={() => navigate('/organizations')} />
  const o = org.data
  const Icon = ICONS[o.short_code] ?? Building2

  const generateReport = async () => {
    try {
      const [monthly, top] = await Promise.all([
        supabase.rpc('monthly_sales', { p_org: id, p_months: 12 }).then(unwrap),
        supabase.rpc('top_products', { p_from: yearStart(), p_to: today(), p_org: id, p_limit: 10 }).then(unwrap),
      ])
      const s = summary.data ?? {}
      const lines = [
        toCsv([{ k: 'Organization', v: o.name }, { k: 'Code', v: o.org_code }, { k: 'Manager', v: o.manager_name ?? '' }, { k: 'Period', v: `${yearStart()} to ${today()}` },
          { k: 'Net sales (completed)', v: s.net_sales }, { k: 'Transactions', v: s.transactions }, { k: 'Active products', v: s.products },
          { k: 'Inventory units', v: s.inventory_units }, { k: 'Low-stock products', v: s.low_stock_products }, { k: 'Out-of-stock products', v: s.out_of_stock_products }],
          [{ header: 'Metric', value: (r) => r.k }, { header: 'Value', value: (r) => r.v }]),
        '', toCsv(monthly, [{ header: 'Month', value: (r) => r.month }, { header: 'Net sales', value: (r) => r.net_sales }, { header: 'Transactions', value: (r) => r.txn_count }]),
        '', toCsv(top, [{ header: 'Top product', value: (r) => r.product_name }, { header: 'Units sold', value: (r) => r.units_sold }, { header: 'Revenue', value: (r) => r.revenue }]),
      ]
      downloadCsv(`${o.name.toLowerCase()}-report-${today()}.csv`, lines.join('\r\n'))
      supabase.rpc('log_activity', { p_action: `Generated ${o.name} report`, p_module: 'Reports', p_org: id })
      toast.success('Report downloaded', `${o.name} summary exported as CSV.`)
    } catch { toast.error('Couldn’t generate the report', 'Please try again.') }
  }

  return (
    <>
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[11px] text-ink-muted">
        <Link to="/organizations" className="hover:text-ink">Organizations</Link><ChevronRight size={12} /><span className="text-brand">{o.name}</span>
      </nav>

      <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-wash text-brand"><Icon size={22} /></div>
          <div>
            <div className="flex items-center gap-2"><h1 className="text-[22px] text-ink">{o.name}</h1><ActiveBadge active={o.is_active} /></div>
            <p className="text-[11px] text-ink-muted">{o.org_code} · Manager: {o.manager_name ?? 'not assigned'} · Updated {formatDate(o.updated_at)}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button icon={Pencil} onClick={() => setEditing(true)}>Edit organization</Button>
          <Button variant="primary" icon={FileText} onClick={generateReport}>Generate report</Button>
        </div>
      </Card>

      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'Overview' && <Overview org={o} summary={summary} setTab={setTab} />}
      {tab === 'Products' && <ProductsTab orgId={id} />}
      {tab === 'Staff' && <StaffTab orgId={id} />}
      {tab === 'Customers' && <CustomersTab orgId={id} />}
      {tab === 'Transactions' && <TransactionsTab orgId={id} />}
      {tab === 'Inventory' && <InventoryTab orgId={id} />}
      {tab === 'Reports' && <ReportsTab orgId={id} name={o.name} />}

      <OrgFormModal open={editing} org={o} onClose={() => setEditing(false)} onSaved={org.reload} />
    </>
  )
}

function Overview({ org, summary, setTab }) {
  const s = summary.data
  const monthly = useQuery(async () => unwrap(await supabase.rpc('monthly_sales', { p_org: org.id, p_months: 8 })), [org.id])
  const alerts = useQuery(async () => unwrap(await supabase.from('v_products').select('id,name,stock_quantity,reorder_threshold,stock_status')
    .eq('organization_id', org.id).eq('is_active', true).in('stock_status', ['low_stock', 'out_of_stock']).order('stock_quantity').limit(6)), [org.id])
  const txns = useQuery(async () => unwrap(await supabase.from('v_transactions').select('id,txn_code,occurred_at,customer_name,first_product,item_count,total')
    .eq('organization_id', org.id).order('occurred_at', { ascending: false }).limit(5)), [org.id])
  const staffTotals = useQuery(async () => {
    const all = unwrap(await supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('organization_id', org.id))
    return all.count
  }, [org.id])
  const newThisMonth = useQuery(async () => {
    const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0)
    return unwrap(await supabase.from('products').select('id', { count: 'exact', head: true }).eq('organization_id', org.id).gte('created_at', d.toISOString())).count
  }, [org.id])

  const units = Number(s?.inventory_units ?? 0)
  const pct = (v) => (units ? (Number(v) / units) * 100 : 0)
  const activePct = staffTotals.data ? Math.round((org.staff_count / staffTotals.data) * 1000) / 10 : null
  const lowCount = Number(s?.low_stock_products ?? 0); const outCount = Number(s?.out_of_stock_products ?? 0)

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={Package} tone="violet" value={num(s?.products)} label="Products" loading={summary.loading} badge={newThisMonth.data ? `+${newThisMonth.data} this month` : undefined} badgeTone="success" />
        <StatCard icon={Users} tone="green" value={num(org.staff_count)} label="Staff" loading={summary.loading} badge={activePct !== null ? `${activePct}% active` : undefined} />
        <StatCard icon={ContactRound} value={num(s?.customers)} label="Customers" loading={summary.loading} />
        <StatCard icon={BadgeDollarSign} tone="green" value={moneyCompact(s?.net_sales)} label="Net sales (year to date)" loading={summary.loading} />
      </div>
      {summary.error && <ErrorState message={summary.error} onRetry={summary.reload} />}

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <Card className="flex flex-col gap-3 p-[18px]">
          <CardHeader title={`${org.name} sales`} subtitle={`Monthly net sales · ${new Date().getFullYear()}`} />
          {monthly.loading ? <Spinner /> : monthly.error ? <ErrorState message={monthly.error} onRetry={monthly.reload} /> : <SalesBars data={monthly.data} height={170} />}
          {monthly.data && <div className="flex items-center justify-between text-[11px]"><span className="text-ink-muted">This month</span><b className="text-[14px] text-ink">{money(monthly.data.at(-1)?.net_sales)}</b></div>}
        </Card>
        <Card className="flex flex-col gap-4 p-[18px]">
          <CardHeader title="Inventory position" subtitle={`${num(units)} units across ${num(s?.products)} products`} />
          <ProgressRow label="In stock (units)" value={num(s?.healthy_units)} pct={pct(s?.healthy_units)} color="#18845b" />
          <ProgressRow label="Low stock (units)" value={num(s?.low_stock_units)} pct={pct(s?.low_stock_units)} color="#b76a13" />
          <ProgressRow label="Out of stock (products)" value={num(outCount)} pct={s?.products ? (outCount / s.products) * 100 : 0} color="#c53d4d" />
          <Button icon={ArrowRight} onClick={() => setTab('Inventory')} className="self-end">Review inventory</Button>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <Card className="flex flex-col gap-3 p-[18px]">
          <CardHeader title="Inventory alerts" subtitle="Items requiring attention" />
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-lg bg-warning-soft p-3"><p className="text-[22px] text-warning">{lowCount}</p><p className="text-[11px] text-warning">Low stock</p></div>
            <div className="rounded-lg bg-danger-soft p-3"><p className="text-[22px] text-danger">{outCount}</p><p className="text-[11px] text-danger">Out of stock</p></div>
          </div>
          {alerts.loading ? <Spinner /> : alerts.data?.length === 0 ? <p className="py-4 text-center text-[12px] text-ink-muted">All products are well stocked.</p> :
            <ul>{alerts.data?.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-[11px]"><span className="truncate text-ink-2">{p.name}</span>
                <Badge tone={p.stock_status === 'out_of_stock' ? 'danger' : 'warning'}>{p.stock_quantity} / {p.reorder_threshold}</Badge></li>))}</ul>}
        </Card>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between"><div><h3 className="text-[15px] font-bold text-ink">Recent {org.name} transactions</h3><p className="text-[11px] text-ink-muted">Latest sales processed by organization staff</p></div>
            <Link to={`/transactions?org=${org.id}`} className="inline-flex h-[38px] items-center rounded-lg border border-line-strong bg-white px-3.5 text-[13px] text-ink-2 hover:bg-surface">View all</Link></div>
          <TransactionsTable query={txns} />
        </div>
      </div>
    </>
  )
}

function TransactionsTable({ query }) {
  return <DataTable loading={query.loading} error={query.error} onRetry={query.reload} rows={query.data} columns={[
    { key: 'txn_code', header: 'Transaction' },
    { key: 'occurred_at', header: 'Date', render: (r) => formatShortDateTime(r.occurred_at) },
    { key: 'customer_name', header: 'Customer', render: (r) => r.customer_name ?? 'Walk-in' },
    { key: 'first_product', header: 'Product', render: (r) => r.first_product ? `${r.first_product}${r.item_count > 1 ? ` +${r.item_count - 1} more` : ''}` : '—' },
    { key: 'total', header: 'Amount', render: (r) => money(r.total) },
  ]} />
}

function ProductsTab({ orgId }) {
  const q = useQuery(async () => unwrap(await supabase.from('v_products').select('*').eq('organization_id', orgId).order('name').limit(200)), [orgId])
  return <DataTable loading={q.loading} error={q.error} onRetry={q.reload} rows={q.data} columns={[
    { key: 'product_code', header: 'Product ID' },
    { key: 'name', header: 'Name', render: (p) => <div className="leading-tight"><p className="text-[12px] font-bold text-ink">{p.name}</p><p className="text-[10px] text-ink-muted">SKU {p.sku}</p></div> },
    { key: 'category_name', header: 'Category', render: (p) => p.category_name ?? '—' },
    { key: 'price', header: 'Price', render: (p) => money(p.price) },
    { key: 'stock_quantity', header: 'Stock', render: (p) => num(p.stock_quantity) },
    { key: 'stock_status', header: 'Status', render: (p) => p.is_active ? <StockBadge status={p.stock_status} /> : <Badge>Inactive</Badge> },
  ]} footer={<span>Showing up to 200 products. Use the Products page for search and editing.</span>} />
}

function StaffTab({ orgId }) {
  const q = useQuery(async () => unwrap(await supabase.from('v_staff').select('*').eq('organization_id', orgId).order('full_name')), [orgId])
  return <DataTable loading={q.loading} error={q.error} onRetry={q.reload} rows={q.data} columns={[
    { key: 'staff_code', header: 'Staff ID' },
    { key: 'full_name', header: 'Name / email', render: (p) => <div className="leading-tight"><p className="text-[12px] text-ink">{p.full_name}</p><p className="text-[10px] text-ink-muted">{p.email}</p></div> },
    { key: 'role', header: 'Role', render: (p) => <Badge tone={p.role === 'org_manager' ? 'info' : 'neutral'}>{ROLE_LABELS[p.role]}</Badge> },
    { key: 'is_active', header: 'Account status', render: (p) => <ActiveBadge active={p.is_active} /> },
    { key: 'last_login_at', header: 'Last login', render: (p) => formatShortDateTime(p.last_login_at) },
  ]} />
}

function CustomersTab({ orgId }) {
  const q = useQuery(async () => unwrap(await supabase.rpc('org_customers', { p_org: orgId })), [orgId])
  return <DataTable rowKey="customer_id" loading={q.loading} error={q.error} onRetry={q.reload} rows={q.data} columns={[
    { key: 'customer_code', header: 'Customer ID' },
    { key: 'full_name', header: 'Name / email', render: (c) => <div className="leading-tight"><p className="text-[12px] text-ink">{c.full_name}</p><p className="text-[10px] text-ink-muted">{c.email ?? ''}</p></div> },
    { key: 'purchases', header: 'Purchases', render: (c) => num(c.purchases) },
    { key: 'total_spent', header: 'Total spending', render: (c) => money(c.total_spent) },
    { key: 'last_txn_at', header: 'Last transaction', render: (c) => formatShortDateTime(c.last_txn_at) },
  ]} />
}

function TransactionsTab({ orgId }) {
  const q = useQuery(async () => unwrap(await supabase.from('v_transactions').select('id,txn_code,occurred_at,customer_name,first_product,item_count,total,status')
    .eq('organization_id', orgId).order('occurred_at', { ascending: false }).limit(25)), [orgId])
  return <TransactionsTable query={q} />
}

function InventoryTab({ orgId }) {
  const q = useQuery(async () => unwrap(await supabase.from('v_products').select('*').eq('organization_id', orgId).eq('is_active', true).order('stock_quantity').limit(200)), [orgId])
  return <DataTable loading={q.loading} error={q.error} onRetry={q.reload} rows={q.data} columns={[
    { key: 'name', header: 'Product' },
    { key: 'stock_quantity', header: 'Current stock', render: (p) => num(p.stock_quantity) },
    { key: 'reorder_threshold', header: 'Threshold', render: (p) => num(p.reorder_threshold) },
    { key: 'stock_status', header: 'Stock status', render: (p) => <StockBadge status={p.stock_status} /> },
    { key: 'last_movement_at', header: 'Last updated', render: (p) => formatShortDateTime(p.last_movement_at ?? p.updated_at) },
  ]} footer={<Link to="/inventory" className="text-brand hover:underline">Open inventory control to adjust stock</Link>} />
}

function ReportsTab({ orgId, name }) {
  const monthly = useQuery(async () => unwrap(await supabase.rpc('monthly_sales', { p_org: orgId, p_months: 12 })), [orgId])
  const top = useQuery(async () => unwrap(await supabase.rpc('top_products', { p_from: yearStart(), p_to: today(), p_org: orgId, p_limit: 5 })), [orgId])
  const total = useMemo(() => (monthly.data ?? []).reduce((a, r) => a + Number(r.net_sales), 0), [monthly.data])
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="flex flex-col gap-3 p-[18px]">
        <CardHeader title={`${name} sales trend`} subtitle={`Last 12 months · ${money(total)} net sales`} />
        {monthly.loading ? <Spinner /> : monthly.error ? <ErrorState message={monthly.error} onRetry={monthly.reload} /> : <SalesBars data={monthly.data} height={200} />}
      </Card>
      <Card className="flex flex-col gap-3 p-[18px]">
        <CardHeader title="Top products" subtitle="Year to date, by revenue" />
        {top.loading ? <Spinner /> : top.error ? <ErrorState message={top.error} onRetry={top.reload} /> : top.data.length === 0 ? <p className="py-6 text-center text-[12px] text-ink-muted">No completed sales yet.</p> :
          <ol className="divide-y divide-line">{top.data.map((p, i) => (
            <li key={p.product_id} className="flex items-center justify-between py-2.5 text-[12px]"><span><span className="mr-2 text-brand">#{i + 1}</span>{p.product_name}</span><b>{money(p.revenue)}</b></li>))}</ol>}
        <p className="text-[11px] text-ink-muted">Use “Generate report” above to download a CSV summary.</p>
      </Card>
    </div>
  )
}
