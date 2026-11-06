import { useMemo, useState } from 'react'
import { RefreshCw, FileSpreadsheet, Printer, BadgeDollarSign, CreditCard, Boxes, ContactRound, TriangleAlert, XCircle, CheckCircle2 } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Card, { CardHeader } from '../components/ui/Card'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import StatCard from '../components/ui/StatCard'
import ProgressRow from '../components/ui/ProgressRow'
import DataTable from '../components/ui/DataTable'
import { Field, Select } from '../components/ui/Field'
import { ErrorState, Spinner } from '../components/ui/States'
import { StockBadge } from '../components/ui/Badges'
import DateRangePicker from '../components/DateRangePicker'
import SalesBars from '../components/charts/SalesBars'
import { useToast } from '../components/ui/Toast'
import useQuery from '../hooks/useQuery'
import { supabase } from '../lib/supabaseClient'
import { unwrap } from '../lib/db'
import { formatRange, isValidRange, presetRange, previousRange } from '../lib/dates'
import { fastestGrowth, withShares } from '../lib/dashboardData'
import { isNegativeChange, money, moneyCompact, num, pctChange, PAYMENT_LABELS } from '../lib/format'
import { ORG_COLORS } from '../lib/theme'
import { toCsv, downloadCsv } from '../lib/csv'
import { printArea } from '../lib/print'
import { useSettings } from '../context/SettingsContext'

export const REPORT_TYPES = { consolidated: 'Consolidated performance', sales: 'Sales report', inventory: 'Inventory report' }

const Section = ({ title, subtitle, children }) => (<section className="flex flex-col gap-2"><div><h2 className="text-[15px] font-bold text-ink">{title}</h2>{subtitle && <p className="text-[11px] text-ink-muted">{subtitle}</p>}</div>{children}</section>)
function Panel({ q, children }) {
  if (q.loading) return <Spinner />
  if (q.error) return <ErrorState message={q.error} onRetry={q.reload} />
  if (q.data == null) return null
  return children(q.data)
}
const changeBadge = (c) => (c ? { badge: c, badgeTone: isNegativeChange(c) ? 'danger' : 'success' } : {})

export default function Reports() {
  const toast = useToast()
  const { settings } = useSettings()
  const [type, setType] = useState('consolidated')
  const [range, setRange] = useState(() => presetRange('month'))
  const [org, setOrg] = useState('all')
  const [version, setVersion] = useState(0)
  const [updated, setUpdated] = useState(() => new Date())
  const ok = isValidRange(range)
  const p_org = org === 'all' ? null : org
  const prev = ok ? previousRange(range) : range
  const dep = [range.from, range.to, org, version]
  const scoped = (rows) => (org === 'all' ? rows : rows.filter((r) => r.organization_id === org))
  const when = (cond, fn) => async () => (ok && cond ? fn() : null)
  const rpc = async (name, a) => unwrap(await supabase.rpc(name, a))

  const orgs = useQuery(async () => unwrap(await supabase.from('organizations').select('id,name').order('name')), [])
  const summary = useQuery(when(type === 'consolidated' || type === 'inventory', () => rpc('dashboard_summary', { p_org, p_from: range.from, p_to: range.to })), [...dep, type])
  const byOrg = useQuery(when(type !== 'inventory', async () => scoped(await rpc('sales_by_organization', { p_from: range.from, p_to: range.to }))), [...dep, type])
  const byOrgPrev = useQuery(when(type === 'consolidated', async () => scoped(await rpc('sales_by_organization', { p_from: prev.from, p_to: prev.to }))), [...dep, type])
  const monthly = useQuery(when(type !== 'inventory', () => rpc('monthly_sales', { p_org, p_months: 8 })), [org, version, type, range.from, range.to])
  const top = useQuery(when(type !== 'inventory', () => rpc('top_products', { p_from: range.from, p_to: range.to, p_org, p_limit: type === 'sales' ? 10 : 4 })), [...dep, type])
  const kpi = useQuery(when(type === 'sales', () => rpc('transaction_kpis', { p_from: range.from, p_to: range.to, p_org })), [...dep, type])
  const pay = useQuery(when(type === 'sales', () => rpc('payment_breakdown', { p_from: range.from, p_to: range.to, p_org })), [...dep, type])
  const invOrg = useQuery(when(type === 'inventory', async () => scoped(await rpc('inventory_by_organization'))), [...dep, type])
  const cats = useQuery(when(type === 'inventory', () => rpc('stock_by_category', { p_org })), [...dep, type])
  const lowList = useQuery(when(type === 'inventory', async () => {
    let q = supabase.from('v_products').select('id,name,organization_name,category_name,stock_quantity,reorder_threshold,stock_status').eq('is_active', true).in('stock_status', ['low_stock', 'out_of_stock'])
    if (p_org) q = q.eq('organization_id', p_org)
    return unwrap(await q.order('stock_quantity').limit(100))
  }), [...dep, type])

  const s = summary.data
  const shares = useMemo(() => withShares(byOrg.data ?? []), [byOrg.data])
  const growth = byOrg.data && byOrgPrev.data ? fastestGrowth(byOrg.data, byOrgPrev.data) : null
  const scopeName = org === 'all' ? 'All organizations' : orgs.data?.find((o) => o.id === org)?.name ?? '—'
  const totalSales = (byOrg.data ?? []).reduce((a, r) => a + Number(r.net_sales), 0)
  const totalTxns = (byOrg.data ?? []).reduce((a, r) => a + Number(r.txn_count), 0)

  const generate = () => {
    if (!ok) return toast.error('Choose a valid date range first')
    setVersion((v) => v + 1); setUpdated(new Date())
    supabase.rpc('log_activity', { p_action: `Generated ${REPORT_TYPES[type].toLowerCase()}`, p_module: 'Reports', p_details: { period: formatRange(range), scope: scopeName } })
    toast.success('Report generated', `${REPORT_TYPES[type]} · ${formatRange(range)} · ${scopeName}`)
  }

  const section = (title, rows, cols) => `${title}\r\n${toCsv(rows, cols)}`
  const exportCsv = () => {
    const parts = [toCsv([['Report', REPORT_TYPES[type]], ['Period', formatRange(range)], ['Scope', scopeName], ['Generated', updated.toISOString()]], [{ header: 'Item', value: (r) => r[0] }, { header: 'Value', value: (r) => r[1] }])]
    const orgCols = [{ header: 'Organization', value: (r) => r.organization_name }, { header: 'Net sales', value: (r) => r.net_sales }, { header: 'Transactions', value: (r) => r.txn_count }, { header: 'Products', value: (r) => r.product_count }, { header: 'Inventory units', value: (r) => r.inventory_units }, { header: 'Customers', value: (r) => r.customer_count }, { header: 'Staff', value: (r) => r.staff_count }]
    const topCols = [{ header: 'Product', value: (r) => r.product_name }, { header: 'Organization', value: (r) => r.organization_name }, { header: 'Units sold', value: (r) => r.units_sold }, { header: 'Revenue', value: (r) => r.revenue }]
    const monthCols = [{ header: 'Month', value: (r) => r.month }, { header: 'Net sales', value: (r) => r.net_sales }, { header: 'Transactions', value: (r) => r.txn_count }]
    if (type !== 'inventory') {
      if (byOrg.data) parts.push(section('Sales by organization', byOrg.data, orgCols))
      if (monthly.data) parts.push(section('Monthly sales', monthly.data, monthCols))
      if (top.data) parts.push(section('Top products', top.data, topCols))
    }
    if (type === 'sales' && pay.data) parts.push(section('Sales by payment method', pay.data, [{ header: 'Method', value: (r) => PAYMENT_LABELS[r.payment_method] ?? r.payment_method }, { header: 'Transactions', value: (r) => r.txn_count }, { header: 'Net sales', value: (r) => r.net_sales }]))
    if (type === 'inventory') {
      if (invOrg.data) parts.push(section('Inventory by organization', invOrg.data, [{ header: 'Organization', value: (r) => r.organization_name }, { header: 'Units', value: (r) => r.total_units }, { header: 'Products', value: (r) => r.product_count }, { header: 'Low stock products', value: (r) => r.low_stock_products }, { header: 'Out of stock products', value: (r) => r.out_of_stock_products }, { header: 'Healthy %', value: (r) => r.healthy_pct }]))
      if (cats.data) parts.push(section('Stock by category', cats.data, [{ header: 'Organization', value: (r) => r.organization_name }, { header: 'Category', value: (r) => r.category_name }, { header: 'Products', value: (r) => r.product_count }, { header: 'Units', value: (r) => r.units }, { header: 'Low stock', value: (r) => r.low_stock_products }, { header: 'Out of stock', value: (r) => r.out_of_stock_products }]))
      if (lowList.data) parts.push(section('Items needing attention', lowList.data, [{ header: 'Product', value: (r) => r.name }, { header: 'Organization', value: (r) => r.organization_name }, { header: 'Category', value: (r) => r.category_name }, { header: 'Stock', value: (r) => r.stock_quantity }, { header: 'Threshold', value: (r) => r.reorder_threshold }, { header: 'Status', value: (r) => r.stock_status }]))
    }
    downloadCsv(`${type}-report-${range.from}-to-${range.to}.csv`, parts.join('\r\n\r\n'))
    supabase.rpc('log_activity', { p_action: `Exported ${REPORT_TYPES[type].toLowerCase()} (CSV)`, p_module: 'Reports' })
    toast.success('Report exported', 'CSV opens in Excel or any spreadsheet app.')
  }
  const print = () => { supabase.rpc('log_activity', { p_action: `Printed ${REPORT_TYPES[type].toLowerCase()}`, p_module: 'Reports' }); printArea('report') }

  return (
    <>
      <PageHeader crumb="Analytics / Reports" title={type === 'consolidated' ? 'Consolidated reports' : REPORT_TYPES[type]}
        description="Compare organization performance and create audit-ready operational exports."
        actions={<>
          <Button variant="primary" icon={RefreshCw} onClick={generate}>Generate report</Button>
          <Button icon={FileSpreadsheet} onClick={exportCsv} disabled={!ok}>Excel (CSV)</Button>
          <Button icon={Printer} onClick={print} disabled={!ok}>Print / PDF</Button>
        </>} />

      <Card className="no-print flex flex-wrap items-end gap-4 p-4">
        <div className="w-56"><Field label="Report type" htmlFor="rt"><Select id="rt" value={type} onChange={(e) => setType(e.target.value)}>{Object.entries(REPORT_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field></div>
        <div><span className="field-label">Period</span><DateRangePicker value={range} onChange={setRange} align="left" /></div>
        <div className="w-52"><Field label="Scope" htmlFor="rs"><Select id="rs" value={org} onChange={(e) => setOrg(e.target.value)}><option value="all">All organizations</option>{orgs.data?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field></div>
        <Badge tone="success" className="ml-auto">Updated {updated.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</Badge>
      </Card>
      {!ok && <p role="alert" className="text-[12px] text-danger">Choose a valid date range (From must not be after To).</p>}

      <div id="report-print" className="flex flex-col gap-[22px]">
        <div className="hidden print:block"><h1 className="text-[20px]">{settings.company_name} — {REPORT_TYPES[type]}</h1><p className="text-[12px]">Period: {formatRange(range)} · Scope: {scopeName} · Generated {updated.toLocaleString()}</p></div>

        {type === 'consolidated' && (<>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard icon={BadgeDollarSign} tone="green" label="Total sales" loading={byOrg.loading} value={moneyCompact(totalSales)} {...changeBadge(summary.data ? pctChange(summary.data.net_sales, summary.data.net_sales_prev) : null)} />
            <StatCard icon={CreditCard} label="Transactions" loading={byOrg.loading} value={num(totalTxns)} {...changeBadge(summary.data ? pctChange(summary.data.transactions, summary.data.transactions_prev) : null)} />
            <StatCard icon={Boxes} tone="amber" label="Inventory" loading={summary.loading} value={num(s?.inventory_units)} badge={s?.inventory_units ? `${((s.healthy_units / s.inventory_units) * 100).toFixed(1)}% healthy` : undefined} />
            <StatCard icon={ContactRound} tone="violet" label="Customers" loading={summary.loading} value={num(s?.customers)} />
          </div>
          <Section title="Organization reports" subtitle="Sales, transactions, inventory, products, customers and staff">
            <Panel q={byOrg}>{() => (<div className="grid gap-4 lg:grid-cols-3">{shares.map((r) => {
              const p = byOrgPrev.data?.find((x) => x.organization_id === r.organization_id); const c = p ? pctChange(r.net_sales, p.net_sales) : null
              return (<Card key={r.organization_id} className="flex flex-col gap-2.5 p-4">
                <div className="flex items-center justify-between"><h3 className="text-[13px] font-bold text-ink">{r.organization_name}</h3>{c && <Badge tone={isNegativeChange(c) ? 'danger' : 'success'}>{c}</Badge>}</div>
                <p className="text-[22px] text-ink">{moneyCompact(r.net_sales)}</p>
                <dl className="grid grid-cols-3 gap-2 text-[10px] text-ink-muted">{[['Txns', num(r.txn_count)], ['Inventory', num(r.inventory_units)], ['Products', num(r.product_count)]].map(([k, v]) => <div key={k}><dd className="text-[13px] font-bold text-ink">{v}</dd><dt>{k}</dt></div>)}</dl>
                <p className="text-[10px] text-ink-muted">{num(r.customer_count)} customers · {num(r.staff_count)} staff</p></Card>)})}</div>)}</Panel>
          </Section>
          <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            <Card className="flex flex-col gap-3 p-[18px]"><CardHeader title="Monthly performance" subtitle="Consolidated net sales · last 8 months" />
              <Panel q={monthly}>{(rows) => <SalesBars data={rows} height={170} />}</Panel>
              <div className="flex flex-wrap gap-2">{shares.map((r, i) => <Badge key={r.organization_id} tone={i === 0 ? 'info' : i === 1 ? 'violet' : 'neutral'}>{r.organization_name} {Math.round(r.share)}%</Badge>)}</div></Card>
            <Card className="flex flex-col gap-4 p-[18px]"><CardHeader title="Organization comparison" subtitle="Share of consolidated sales" />
              {shares.map((r, i) => <ProgressRow key={r.organization_id} label={r.organization_name} value={`${Math.round(r.share)}% · ${moneyCompact(r.net_sales)}`} pct={r.share} color={ORG_COLORS[i % ORG_COLORS.length]} />)}
              {growth && <p className="rounded-lg bg-surface p-3 text-[11px] text-ink-2">{growth.name} grew fastest, up {growth.pct.toFixed(1)}% compared with the previous period.</p>}</Card>
          </div>
          <Section title="Top products" subtitle={`Revenue · ${formatRange(range)}`}>
            <Panel q={top}>{(rows) => rows.length === 0 ? <p className="text-[12px] text-ink-muted">No completed sales in this period.</p> : (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{rows.map((p, i) => <Card key={p.product_id} className="p-4"><p className="text-[11px] text-brand">#{i + 1}</p><p className="truncate text-[12px] text-ink">{p.product_name}</p><p className="text-[18px] text-ink">{moneyCompact(p.revenue)}</p></Card>)}</div>)}</Panel>
          </Section></>)}

        {type === 'sales' && (<>
          <Panel q={kpi}>{(k) => k && (<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard icon={CreditCard} label="Transactions" value={num(k.total_count)} badge={money(k.total_amount, { compact: true })} />
            <StatCard icon={CheckCircle2} tone="green" label="Completed" value={num(k.completed_count)} badge={money(k.completed_amount, { compact: true })} badgeTone="success" />
            <StatCard icon={TriangleAlert} tone="amber" label="Pending" value={num(k.pending_count)} badge={money(k.pending_amount, { compact: true })} badgeTone="warning" />
            <StatCard icon={XCircle} tone="violet" label="Refunded / cancelled" value={num(k.refunded_count)} badge={money(k.refunded_amount, { compact: true })} badgeTone="danger" /></div>)}</Panel>
          <Card className="flex flex-col gap-3 p-[18px]"><CardHeader title="Sales trend" subtitle="Net sales · last 8 months" /><Panel q={monthly}>{(rows) => <SalesBars data={rows} height={180} />}</Panel></Card>
          <Section title="Sales by organization"><Panel q={byOrg}>{(rows) => <DataTable rowKey="organization_id" rows={rows} columns={[{ key: 'organization_name', header: 'Organization' }, { key: 'net_sales', header: 'Net sales', render: (r) => money(r.net_sales) }, { key: 'txn_count', header: 'Transactions', render: (r) => num(r.txn_count) }, { key: 'customer_count', header: 'Customers', render: (r) => num(r.customer_count) }]} />}</Panel></Section>
          <Section title="Sales by payment method" subtitle="Completed sales"><Panel q={pay}>{(rows) => <DataTable rowKey="payment_method" rows={rows} columns={[{ key: 'payment_method', header: 'Method', render: (r) => PAYMENT_LABELS[r.payment_method] ?? r.payment_method }, { key: 'txn_count', header: 'Transactions', render: (r) => num(r.txn_count) }, { key: 'net_sales', header: 'Net sales', render: (r) => money(r.net_sales) }]} />}</Panel></Section>
          <Section title="Product performance" subtitle="Top 10 by revenue"><Panel q={top}>{(rows) => <DataTable rowKey="product_id" rows={rows} columns={[{ key: 'rank', header: '#', render: (r) => rows.indexOf(r) + 1 }, { key: 'product_name', header: 'Product' }, { key: 'organization_name', header: 'Organization' }, { key: 'units_sold', header: 'Units sold', render: (r) => num(r.units_sold) }, { key: 'revenue', header: 'Revenue', render: (r) => money(r.revenue) }]} />}</Panel></Section></>)}

        {type === 'inventory' && (<>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard icon={Boxes} label="Total units" loading={summary.loading} value={num(s?.inventory_units)} badge={`${num(s?.products)} products`} />
            <StatCard icon={CheckCircle2} tone="green" label="Healthy units" loading={summary.loading} value={num(s?.healthy_units)} badge={s?.inventory_units ? `${((s.healthy_units / s.inventory_units) * 100).toFixed(1)}%` : undefined} badgeTone="success" />
            <StatCard icon={TriangleAlert} tone="amber" label="Low-stock products" loading={summary.loading} value={num(s?.low_stock_products)} />
            <StatCard icon={XCircle} tone="violet" label="Out-of-stock products" loading={summary.loading} value={num(s?.out_of_stock_products)} />
          </div>
          <Section title="Inventory by organization"><Panel q={invOrg}>{(rows) => <DataTable rowKey="organization_id" rows={rows} columns={[{ key: 'organization_name', header: 'Organization' }, { key: 'total_units', header: 'Units', render: (r) => num(r.total_units) }, { key: 'product_count', header: 'Products', render: (r) => num(r.product_count) }, { key: 'low_stock_products', header: 'Low stock', render: (r) => num(r.low_stock_products) }, { key: 'out_of_stock_products', header: 'Out of stock', render: (r) => num(r.out_of_stock_products) }, { key: 'healthy_pct', header: 'Healthy', render: (r) => `${Number(r.healthy_pct).toFixed(1)}%` }]} />}</Panel></Section>
          <Section title="Stock by category"><Panel q={cats}>{(rows) => <DataTable rowKey="k" rows={rows.map((r) => ({ ...r, k: `${r.organization_name}|${r.category_name}` }))} columns={[{ key: 'organization_name', header: 'Organization' }, { key: 'category_name', header: 'Category' }, { key: 'product_count', header: 'Products', render: (r) => num(r.product_count) }, { key: 'units', header: 'Units', render: (r) => num(r.units) }, { key: 'low_stock_products', header: 'Low', render: (r) => num(r.low_stock_products) }, { key: 'out_of_stock_products', header: 'Out', render: (r) => num(r.out_of_stock_products) }]} />}</Panel></Section>
          <Section title="Items needing attention" subtitle="Low or out of stock (up to 100)"><Panel q={lowList}>{(rows) => <DataTable rows={rows} columns={[{ key: 'name', header: 'Product' }, { key: 'organization_name', header: 'Organization' }, { key: 'category_name', header: 'Category', render: (r) => r.category_name ?? '—' }, { key: 'stock_quantity', header: 'Stock', render: (r) => num(r.stock_quantity) }, { key: 'reorder_threshold', header: 'Threshold', render: (r) => num(r.reorder_threshold) }, { key: 'stock_status', header: 'Status', render: (r) => <StockBadge status={r.stock_status} /> }]} />}</Panel></Section></>)}
      </div>
    </>
  )
}
