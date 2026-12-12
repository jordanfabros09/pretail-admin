import { useState } from 'react'
import { Download, ClipboardList } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Button from '../components/ui/Button'
import DataTable from '../components/ui/DataTable'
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
  const exportCsv = async () => {
    const response = await companyOrgApi('purchases', { organizationId, page: 1, limit: 5000, search: q, status })
    downloadCsv(`purchase-orders-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(response.data || [], [
      { header: 'Purchase order', value: (row) => row.purchase_order_no },
      { header: 'Organization', value: (row) => row.organization_name },
      { header: 'Supplier', value: (row) => row.supplier_name },
      { header: 'Purchase date', value: (row) => row.purchase_date },
      { header: 'Expected date', value: (row) => row.expected_date },
      { header: 'Units', value: (row) => (row.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0) },
      { header: 'Total cost', value: (row) => row.total_amount },
      { header: 'Status', value: (row) => row.status },
    ]))
  }
  const columns = [
    { key: 'purchase_order_no', header: 'Purchase order' },
    { key: 'organization_name', header: 'Organization' },
    { key: 'supplier_name', header: 'Supplier' },
    { key: 'purchase_date', header: 'Purchase date', render: (row) => formatShortDateTime(row.purchase_date) },
    { key: 'units', header: 'Units', render: (row) => num((row.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0)) },
    { key: 'total_amount', header: 'Total cost', render: (row) => money(row.total_amount) },
    { key: 'status', header: 'Status', render: (row) => <Badge tone={row.status === 'received' ? 'success' : row.status === 'cancelled' ? 'danger' : 'warning'}>{row.status || '—'}</Badge> },
  ]
  const hasFilters = Boolean(search || organizationId !== 'all' || status !== 'all')
  return <>
    <PageHeader crumb="Procurement / Purchasing" title="Purchase orders" description="Read-only purchase orders and supplier receiving records from connected operational systems." actions={<Button icon={Download} onClick={exportCsv} disabled={!list.data?.count}>Export purchase orders</Button>} />
    <FilterBar search={search} onSearch={(value) => { setSearch(value); setPage(1) }} searchPlaceholder="Search PO number or supplier…" hasFilters={hasFilters} onClear={() => { setSearch(''); setOrganizationId('all'); setStatus('all'); setPage(1) }} selects={[
      { label: 'Organization', value: organizationId, onChange: (value) => { setOrganizationId(value); setPage(1) }, options: [['all', 'All connected organizations'], ...((organizations.data?.data || []).map((org) => [org.id, org.name]))] },
      { label: 'Status', value: status, onChange: (value) => { setStatus(value); setPage(1) }, options: [['all', 'All statuses'], ...STATUS.map((value) => [value, value.replaceAll('_', ' ')])] },
    ]} />
    <DataTable columns={columns} rows={list.data?.data} loading={list.loading} error={list.error} onRetry={list.reload} empty={<EmptyState icon={ClipboardList} title={hasFilters ? 'No purchase orders match your filters' : 'No purchase orders yet'} message="Clothing purchase orders will appear here when they are recorded in the Clothing Admin system." />} footer={<Pagination page={page} pageSize={PAGE} total={list.data?.count || 0} onPage={setPage} />} />
    {!!list.data?.warnings?.length && <p role="status" className="text-[11px] text-warning">{list.data.warnings.join(' · ')}</p>}
  </>
}
