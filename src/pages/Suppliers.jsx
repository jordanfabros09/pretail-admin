import { useState } from 'react'
import { Download, Truck } from 'lucide-react'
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
import { org1Api } from '../lib/org1Api'
import { money, num } from '../lib/format'
import { toCsv, downloadCsv } from '../lib/csv'

const PAGE = 10

export default function Suppliers() {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const q = useDebounce(cleanSearch(search))
  const list = useQuery(() => org1Api('suppliers', { page, limit: PAGE, search: q }), [page, q])
  const exportCsv = async () => {
    const response = await org1Api('suppliers', { page: 1, limit: 5000, search: q })
    downloadCsv(`org1-suppliers-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(response.data, [
      { header: 'Supplier code', value: (r) => r.supplier_code },
      { header: 'Supplier', value: (r) => r.supplier_name },
      { header: 'Contact person', value: (r) => r.contact_person },
      { header: 'Email', value: (r) => r.email },
      { header: 'Phone', value: (r) => r.phone },
      { header: 'Status', value: (r) => r.status },
      { header: 'Purchase orders', value: (r) => r.purchase_order_count },
      { header: 'Purchase amount', value: (r) => r.purchase_amount },
    ]))
  }
  const columns = [
    { key: 'supplier_code', header: 'Supplier ID' },
    { key: 'supplier_name', header: 'Supplier' },
    { key: 'contact_person', header: 'Contact person', render: (r) => r.contact_person || '—' },
    { key: 'email', header: 'Email', render: (r) => r.email || '—' },
    { key: 'phone', header: 'Phone', render: (r) => r.phone || '—' },
    { key: 'purchase_order_count', header: 'Purchase orders', render: (r) => num(r.purchase_order_count) },
    { key: 'purchase_amount', header: 'Purchase amount', render: (r) => money(r.purchase_amount) },
    { key: 'status', header: 'Status', render: (r) => <Badge tone={r.status === 'active' ? 'success' : 'neutral'}>{r.status}</Badge> },
  ]
  return <>
    <PageHeader crumb="Procurement / Suppliers" title="Supplier directory" description="View Organization 1 suppliers and their recorded purchase activity." actions={<Button icon={Download} onClick={exportCsv}>Export suppliers</Button>} />
    <FilterBar search={search} onSearch={(v) => { setSearch(v); setPage(1) }} searchPlaceholder="Search supplier, code, or email…" hasFilters={Boolean(search)} onClear={() => { setSearch(''); setPage(1) }} />
    <DataTable columns={columns} rows={list.data?.data} loading={list.loading} error={list.error} onRetry={list.reload}
      empty={<EmptyState icon={Truck} title="No suppliers found" message="Suppliers registered in Organization 1 will appear here." />}
      footer={<Pagination page={page} pageSize={PAGE} total={list.data?.count ?? 0} onPage={setPage} />} />
  </>
}
