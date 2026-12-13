import { useState } from 'react'
import { Boxes, Layers, CheckCircle2, AlertTriangle, XCircle, Package } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Card, { CardHeader } from '../components/ui/Card'
import DataTable from '../components/ui/DataTable'
import Pagination from '../components/ui/Pagination'
import FilterBar from '../components/ui/FilterBar'
import ProgressRow from '../components/ui/ProgressRow'
import { StockBadge } from '../components/ui/Badges'
import { EmptyState, Spinner } from '../components/ui/States'
import useQuery from '../hooks/useQuery'
import useDebounce from '../hooks/useDebounce'
import { cleanSearch } from '../lib/db'
import { companyOrgApi } from '../lib/companyOrgApi'
import { formatShortDateTime, num } from '../lib/format'

const PAGE = 10
const ORG_COLORS = ['#2463eb', '#7454c8', '#087f8c', '#b76a13']
const KPI_TONES = { blue: 'text-brand', green: 'text-success', amber: 'text-warning', red: 'text-danger' }

function Kpi({ label, value, sub, icon: Icon, tone, loading }) {
  return (
    <Card className="flex flex-col gap-1.5 p-4">
      <div className="flex items-center justify-between text-[11px] text-ink-muted">{label}<Icon size={16} className={KPI_TONES[tone]} /></div>
      {loading ? <div className="h-6 w-20 animate-pulse rounded bg-line" /> : <p className="text-[22px] leading-none text-ink">{value}</p>}
      <p className="text-[10px] text-ink-muted">{sub}</p>
    </Card>
  )
}

export default function Inventory() {
  const [search, setSearch] = useState('')
  const [org, setOrg] = useState('all')
  const [stock, setStock] = useState('all')
  const [page, setPage] = useState(1)
  const q = useDebounce(cleanSearch(search))

  const orgs = useQuery(() => companyOrgApi('organizations'), [])
  const kpi = useQuery(async () => {
    const s = await companyOrgApi('summary', { organizationId: org })
    const units = s.inventory.units
    return { inventory_units: units, products: s.products_count || 0, healthy_units: s.inventory.healthy_units, low_stock_units: s.inventory.low_stock_units, low_stock_products: s.inventory.low_stock, out_of_stock_products: s.inventory.out_of_stock }
  }, [org])
  const health = useQuery(async () => {
    const rows = await companyOrgApi('organization-performance', { organizationId: org })
    return rows.map((row) => ({
      ...row,
      healthy_pct: row.inventory_units ? (row.healthy_units / row.inventory_units) * 100 : 0,
    }))
  }, [org])
  const list = useQuery(() => companyOrgApi('inventory', { organizationId: org, page, limit: PAGE, search: q, stock: stock === 'all' ? '' : stock }), [q, stock, page, org])

  const change = (setter) => (v) => { setter(v); setPage(1) }
  const hasFilters = Boolean(search || org !== 'all' || stock !== 'all')
  const k = kpi.data
  const units = Number(k?.inventory_units ?? 0)

  const columns = [
    { key: 'name', header: 'Product', render: (p) => (<div className="flex items-center gap-2.5"><div className="flex h-7 w-7 items-center justify-center rounded-md bg-surface text-ink-muted"><Package size={14} /></div>
      <div className="leading-tight"><p className="text-[12px] text-ink">{p.name}</p><p className="text-[10px] text-ink-muted">{p.sku ? `SKU ${p.sku}` : p.slug ? `Slug ${p.slug}` : `ID ${String(p.id || "").slice(0, 8)}`}</p></div></div>) },
    { key: 'organization_name', header: 'Organization' },
    { key: 'stock_quantity', header: 'Current stock', render: (p) => num(p.stock_quantity) },
    { key: 'reorder_threshold', header: 'Threshold', render: (p) => num(p.reorder_threshold) },
    { key: 'stock_status', header: 'Stock status', render: (p) => <StockBadge status={p.stock_status} /> },
    { key: 'last', header: 'Last updated', render: (p) => formatShortDateTime(p.last_movement_at ?? p.updated_at) },
  ]

  return (
    <>
      <PageHeader crumb="Operations / Inventory" title="Inventory control"
        description="Monitor stock positions, reorder thresholds, and inventory across connected organizations." />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Total units" icon={Layers} tone="blue" loading={kpi.loading} value={num(units)} sub={`Across ${num(k?.products)} products`} />
        <Kpi label="In stock" icon={CheckCircle2} tone="green" loading={kpi.loading} value={num(k?.healthy_units)} sub={`${units ? ((k.healthy_units / units) * 100).toFixed(1) : 0}% of inventory`} />
        <Kpi label="Low stock" icon={AlertTriangle} tone="amber" loading={kpi.loading} value={num(k?.low_stock_units)} sub={`${num(k?.low_stock_products)} products below threshold`} />
        <Kpi label="Out of stock" icon={XCircle} tone="red" loading={kpi.loading} value={num(k?.out_of_stock_products)} sub="products unavailable" />
      </div>
      {kpi.error && <p role="alert" className="text-[12px] text-danger">{kpi.error}</p>}

      <FilterBar search={search} onSearch={change(setSearch)} searchPlaceholder="Search by name, SKU or ID…" hasFilters={hasFilters}
        onClear={() => { setSearch(''); setOrg('all'); setStock('all'); setPage(1) }}
        selects={[
          { label: 'Organization', value: org, onChange: change(setOrg), options: [['all', 'All organizations'], ...((orgs.data?.data ?? [])).map((o) => [o.id, o.name])] },
          { label: 'Stock status', value: stock, onChange: change(setStock), options: [['all', 'All stock statuses'], ['in_stock', 'In stock'], ['low_stock', 'Low stock'], ['out_of_stock', 'Out of stock']] },
        ]} />

      <DataTable columns={columns} rows={list.data?.data} loading={list.loading} error={list.error} onRetry={list.reload}
        empty={<EmptyState icon={Boxes} title={hasFilters ? 'No products match your filters' : 'No inventory yet'} message="Inventory records from connected organizations will appear here." />}
        footer={<Pagination page={page} pageSize={PAGE} total={list.data?.count ?? 0} onPage={setPage} />} />

      <Card className="flex max-w-xl flex-col gap-4 p-[18px]">
        <CardHeader title="Stock health by organization" subtitle="Share of units at healthy levels" />
        {health.loading ? <Spinner /> : health.data?.map((o, i) => (
          <ProgressRow key={o.organization_id} label={o.organization_name} value={`${Number(o.healthy_pct).toFixed(1)}%`} pct={Number(o.healthy_pct)} color={ORG_COLORS[i % ORG_COLORS.length]} />))}
      </Card>

    </>
  )
}
