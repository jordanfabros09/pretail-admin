import { useState } from 'react'
import { Download, Truck, Users, PackageCheck, ClipboardList, Activity } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Button from '../components/ui/Button'
import DataTable from '../components/ui/DataTable'
import Card, { CardHeader } from '../components/ui/Card'
import StatCard from '../components/ui/StatCard'
import ProgressRow from '../components/ui/ProgressRow'
import Pagination from '../components/ui/Pagination'
import FilterBar from '../components/ui/FilterBar'
import Badge from '../components/ui/Badge'
import { EmptyState } from '../components/ui/States'
import useQuery from '../hooks/useQuery'
import useDebounce from '../hooks/useDebounce'
import { cleanSearch } from '../lib/db'
import { companyOrgApi } from '../lib/companyOrgApi'
import { money, num } from '../lib/format'
import { toCsv, downloadCsv } from '../lib/csv'

const PAGE = 10

export default function Suppliers() {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [org, setOrg] = useState('all')
  const orgs = useQuery(() => companyOrgApi('organizations'), [])
  const q = useDebounce(cleanSearch(search))
  const list = useQuery(() => companyOrgApi('suppliers', { organizationId: org, page, limit: PAGE, search: q }), [page, q, org])
  const supplierRows = list.data?.data || []
  const activeOnPage = supplierRows.filter((row) => String(row.status || 'active').toLowerCase() === 'active').length
  const suppliersWithOrders = supplierRows.filter((row) => Number(row.purchase_order_count || 0) > 0).length
  const ordersOnPage = supplierRows.reduce((sum, row) => sum + Number(row.purchase_order_count || 0), 0)
  const activeSuppliers = [...supplierRows].sort((a, b) => Number(b.purchase_order_count || 0) - Number(a.purchase_order_count || 0)).slice(0, 5)
  const maxSupplierOrders = Math.max(1, ...activeSuppliers.map((row) => Number(row.purchase_order_count || 0)))
  const exportCsv = async () => {
    const response = await companyOrgApi('suppliers', { organizationId: org, page: 1, limit: 5000, search: q })
    downloadCsv(`company-suppliers-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(response.data, [
      { header: 'Supplier code', value: (r) => r.supplier_code },
      { header: 'Supplier', value: (r) => r.supplier_name },
      { header: 'Contact person', value: (r) => r.contact_person },
      { header: 'Email', value: (r) => r.email },
      { header: 'Phone', value: (r) => r.phone },
      { header: 'Status', value: (r) => r.status },
      { header: 'Purchase orders', value: (r) => r.purchase_order_count },
      { header: 'Recorded PO value', value: (r) => r.purchase_amount },
    ]))
  }
  const columns = [
    { key: 'supplier_code', header: 'Supplier ID' },
    { key: 'supplier_name', header: 'Supplier' },
    { key: 'contact_person', header: 'Contact person', render: (r) => r.contact_person || '—' },
    { key: 'email', header: 'Email', render: (r) => r.email || '—' },
    { key: 'phone', header: 'Phone', render: (r) => r.phone || '—' },
    { key: 'purchase_order_count', header: 'Purchase orders', render: (r) => num(r.purchase_order_count) },
    { key: 'purchase_amount', header: 'Recorded PO value', render: (r) => money(r.purchase_amount) },
    { key: 'status', header: 'Status', render: (r) => <Badge tone={r.status === 'active' ? 'success' : 'neutral'}>{r.status}</Badge> },
  ]
  return <>
    <PageHeader crumb="Procurement / Suppliers" title="Supplier directory" description="View supplier contacts and recorded purchase activity. Coverage follows each source database; Furniture supplier records are read from its raw-material procurement workflow." actions={<Button icon={Download} onClick={exportCsv}>Export suppliers</Button>} />
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <StatCard icon={Users} label="Matching suppliers" value={list.error ? '—' : num(list.data?.count)} loading={list.loading} />
      <StatCard icon={PackageCheck} tone="green" label="Active on this page" value={list.error ? '—' : num(activeOnPage)} loading={list.loading} badge="Current page" />
      <StatCard icon={Activity} tone="violet" label="With purchase activity" value={list.error ? '—' : num(suppliersWithOrders)} loading={list.loading} badge="Current page" />
      <StatCard icon={ClipboardList} tone="amber" label="Recorded purchase orders" value={list.error ? '—' : num(ordersOnPage)} loading={list.loading} badge="Current page" />
    </div>
    <Card className="flex flex-col gap-3 p-4">
      <CardHeader title="Supplier activity" subtitle="Purchase-order volume for the suppliers shown on this page" />
      {list.loading ? <div className="skeleton h-28 rounded-lg" /> : list.error ? <p role="alert" className="rounded-lg bg-danger-soft px-3 py-4 text-center text-[11px] text-danger">Supplier activity could not be loaded. Check the table error below and retry.</p> : activeSuppliers.length && ordersOnPage ? <div className="space-y-3">{activeSuppliers.map((row) => <ProgressRow key={row.id || row.supplier_code} label={row.supplier_name} value={`${num(row.purchase_order_count)} orders`} pct={Number(row.purchase_order_count || 0) / maxSupplierOrders * 100} />)}</div> : <p className="rounded-lg bg-surface px-3 py-4 text-center text-[11px] text-ink-muted">No purchase orders are recorded for the suppliers on this page.</p>}
      <p className="text-[10px] text-ink-faint">The indicators above are page-level summaries; use the filters and pagination to inspect other supplier records.</p>
    </Card>
    <FilterBar search={search} onSearch={(v) => { setSearch(v); setPage(1) }} searchPlaceholder="Search supplier, code, or email…" hasFilters={Boolean(search) || org !== 'all'} onClear={() => { setSearch(''); setOrg('all'); setPage(1) }} selects={[{ label: 'Organization', value: org, onChange: (v) => { setOrg(v); setPage(1) }, options: [['all', 'All organizations'], ...((orgs.data?.data ?? []).map((o) => [o.id, o.name]))] }]} />
    <DataTable columns={columns} rows={list.data?.data} loading={list.loading} error={list.error} onRetry={list.reload}
      empty={<EmptyState icon={Truck} title="No suppliers found" message="Suppliers registered in connected organizations will appear here." />}
      footer={<Pagination page={page} pageSize={PAGE} total={list.data?.count ?? 0} onPage={setPage} />} />
  </>
}
