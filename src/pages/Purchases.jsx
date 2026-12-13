import { useState } from 'react'
import { Download, ClipboardList, CheckCircle2, Clock3, XCircle } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Button from '../components/ui/Button'
import DataTable from '../components/ui/DataTable'
import Card, { CardHeader } from '../components/ui/Card'
import StatCard from '../components/ui/StatCard'
import Pagination from '../components/ui/Pagination'
import FilterBar from '../components/ui/FilterBar'
import Badge from '../components/ui/Badge'
import { EmptyState } from '../components/ui/States'
import useQuery from '../hooks/useQuery'
import useDebounce from '../hooks/useDebounce'
import { cleanSearch } from '../lib/db'
import { companyOrgApi } from '../lib/companyOrgApi'
import { money, num, formatShortDateTime } from '../lib/format'
import { toCsv, downloadCsv } from '../lib/csv'

const PAGE = 10
const STATUS = ['pending', 'received', 'cancelled']

export default function Purchases() {
  const [search, setSearch] = useState('')
  const [organizationId, setOrganizationId] = useState('all')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const q = useDebounce(cleanSearch(search))
  const organizations = useQuery(() => companyOrgApi('organizations'), [])
  const list = useQuery(() => companyOrgApi('purchases', { organizationId, page, limit: PAGE, search: q, status }), [organizationId, page, q, status])
  const purchaseRows = list.data?.data || []
  const statusCount = (value) => purchaseRows.filter((row) => String(row.status || '').toLowerCase() === value).length
  const receivedOnPage = statusCount('received')
  const pendingOnPage = statusCount('pending')
  const cancelledOnPage = statusCount('cancelled')
  const statusTotal = purchaseRows.length
  const exportCsv = async () => {
    const response = await companyOrgApi('purchases', { organizationId, page: 1, limit: 5000, search: q, status })
    downloadCsv(`purchase-orders-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(response.data || [], [
      { header: 'Purchase order', value: (row) => row.purchase_order_no },
      { header: 'Organization', value: (row) => row.organization_name },
      { header: 'Supplier', value: (row) => row.supplier_name },
      { header: 'Purchase date', value: (row) => row.purchase_date },
      { header: 'Expected date', value: (row) => row.expected_date },
      { header: 'Quantities ordered', value: (row) => row.quantity_display || (row.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0) },
      { header: 'Quantities received', value: (row) => row.received_display || (row.items || []).reduce((sum, item) => sum + Number(item.received_quantity || 0), 0) },
      { header: 'Total cost', value: (row) => row.total_amount },
      { header: 'Status', value: (row) => row.status },
    ]))
  }
  const columns = [
    { key: 'purchase_order_no', header: 'Purchase order' },
    { key: 'organization_name', header: 'Organization' },
    { key: 'supplier_name', header: 'Supplier' },
    { key: 'purchase_date', header: 'Purchase date', render: (row) => formatShortDateTime(row.purchase_date) },
    { key: 'quantity_display', header: 'Qty ordered', render: (row) => row.quantity_display || num((row.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0)) },
    { key: 'received_display', header: 'Qty received', render: (row) => row.received_display || num((row.items || []).reduce((sum, item) => sum + Number(item.received_quantity || 0), 0)) },
    { key: 'total_amount', header: 'Total cost', render: (row) => money(row.total_amount) },
    { key: 'status', header: 'Status', render: (row) => <Badge tone={row.status === 'received' ? 'success' : row.status === 'cancelled' ? 'danger' : 'warning'}>{row.display_status || row.status || '—'}</Badge> },
  ]
  const hasFilters = Boolean(search || organizationId !== 'all' || status !== 'all')
  return <>
    <PageHeader crumb="Procurement / Purchasing" title="Purchase orders" description="Read-only purchase orders and receiving records. Purchase coverage follows each connected organization: Furniture purchase orders represent raw-material procurement; Organization 1 does not currently expose purchase orders." actions={<Button icon={Download} onClick={exportCsv} disabled={!list.data?.count}>Export purchase orders</Button>} />
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <StatCard icon={ClipboardList} label="Matching purchase orders" value={list.error ? '—' : num(list.data?.count)} loading={list.loading} />
      <StatCard icon={CheckCircle2} tone="green" label="Received on this page" value={list.error ? '—' : num(receivedOnPage)} loading={list.loading} badge="Current page" />
      <StatCard icon={Clock3} tone="amber" label="Pending on this page" value={list.error ? '—' : num(pendingOnPage)} loading={list.loading} badge="Current page" />
      <StatCard icon={XCircle} tone="violet" label="Cancelled on this page" value={list.error ? '—' : num(cancelledOnPage)} loading={list.loading} badge="Current page" />
    </div>
    <Card className="flex flex-col gap-3 p-4">
      <CardHeader title="Purchase order status" subtitle="Distribution across the currently displayed purchase orders" />
      {list.error ? <p role="alert" className="rounded-lg bg-danger-soft px-3 py-4 text-center text-[11px] text-danger">Purchase status could not be loaded. Check the table error below and retry.</p> : <><div className="flex h-3 overflow-hidden rounded-full bg-surface" role="img" aria-label={`Purchase order status: ${receivedOnPage} received, ${pendingOnPage} pending, ${cancelledOnPage} cancelled`}>
        {statusTotal > 0 && [{ key: 'received', count: receivedOnPage, color: 'bg-success' }, { key: 'pending', count: pendingOnPage, color: 'bg-warning' }, { key: 'cancelled', count: cancelledOnPage, color: 'bg-danger' }].filter((item) => item.count > 0).map((item) => <span key={item.key} className={item.color} style={{ width: `${item.count / statusTotal * 100}%` }} />)}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-[10px] text-ink-muted">
        <span><i className="mr-1.5 inline-block h-2 w-2 rounded-full bg-success" />Received <b className="text-ink">{num(receivedOnPage)}</b></span>
        <span><i className="mr-1.5 inline-block h-2 w-2 rounded-full bg-warning" />Pending <b className="text-ink">{num(pendingOnPage)}</b></span>
        <span><i className="mr-1.5 inline-block h-2 w-2 rounded-full bg-danger" />Cancelled <b className="text-ink">{num(cancelledOnPage)}</b></span>
      </div>
      <p className="text-[10px] text-ink-faint">This status visualization reflects the rows currently displayed, not the full filtered result set.</p></>}
    </Card>
    <FilterBar search={search} onSearch={(value) => { setSearch(value); setPage(1) }} searchPlaceholder="Search PO number or supplier…" hasFilters={hasFilters} onClear={() => { setSearch(''); setOrganizationId('all'); setStatus('all'); setPage(1) }} selects={[
      { label: 'Organization', value: organizationId, onChange: (value) => { setOrganizationId(value); setPage(1) }, options: [['all', 'All connected organizations'], ...((organizations.data?.data || []).map((org) => [org.id, org.name]))] },
      { label: 'Status', value: status, onChange: (value) => { setStatus(value); setPage(1) }, options: [['all', 'All statuses'], ...STATUS.map((value) => [value, value.replaceAll('_', ' ')])] },
    ]} />
    <DataTable columns={columns} rows={list.data?.data} loading={list.loading} error={list.error} onRetry={list.reload} empty={<EmptyState icon={ClipboardList} title={hasFilters ? 'No purchase orders match your filters' : 'No purchase orders yet'} message="Purchase orders will appear here when recorded in a connected source that exposes purchasing data. Furniture purchase orders cover raw-material procurement." />} footer={<Pagination page={page} pageSize={PAGE} total={list.data?.count || 0} onPage={setPage} />} />
    {!!list.data?.warnings?.length && <p role="status" className="text-[11px] text-warning">{list.data.warnings.join(' · ')}</p>}
  </>
}
