import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Building2, ExternalLink, Package, Users } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import Badge from '../components/ui/Badge'
import DataTable from '../components/ui/DataTable'
import FilterBar from '../components/ui/FilterBar'
import { EmptyState } from '../components/ui/States'
import useQuery from '../hooks/useQuery'
import useDebounce from '../hooks/useDebounce'
import { cleanSearch } from '../lib/db'
import { org1Api } from '../lib/org1Api'
import { num } from '../lib/format'

const ORG1_ID = '11111111-1111-4111-8111-111111111111'

function Metric({ icon: Icon, label, value, loading }) {
  return (
    <Card className="flex items-center gap-3 p-4">
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-soft text-brand"><Icon size={17} /></div>
      <div className="leading-tight">
        <p className="text-[20px] text-ink">{loading ? '—' : num(value)}</p>
        <p className="text-[11px] text-ink-muted">{label}</p>
      </div>
    </Card>
  )
}

export default function Organizations() {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const q = useDebounce(cleanSearch(search))
  const directory = useQuery(() => org1Api('organizations'), [])
  const overview = useQuery(() => org1Api('overview'), [])

  const sourceRows = Array.isArray(directory.data?.data) ? directory.data.data : []
  const rows = useMemo(() => sourceRows.filter((org) =>
    !q || `${org.name} ${org.org_name} ${org.id} ${org.currency_code}`.toLowerCase().includes(q.toLowerCase()),
  ), [sourceRows, q])
  const stats = overview.data

  const columns = [
    {
      key: 'name', header: 'Organization', render: (org) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-wash text-brand"><Building2 size={15} /></div>
          <div className="leading-tight"><p className="text-[12px] font-bold text-ink">{org.name}</p><p className="text-[10px] text-ink-muted">{org.id}</p></div>
        </div>
      ),
    },
    { key: 'currency_code', header: 'Currency', render: (org) => org.currency_code || '—' },
    { key: 'products', header: 'Products', render: () => stats ? num(stats.productsCount) : '—' },
    { key: 'staff', header: 'Staff', render: () => stats ? num(stats.staffCount) : '—' },
    { key: 'customers', header: 'Customers', render: () => stats ? num(stats.customersCount) : '—' },
    { key: 'connection', header: 'Data connection', render: () => <Badge tone="success">Connected</Badge> },
    { key: 'actions', header: 'Details', render: (org) => (
      <Button icon={ExternalLink} onClick={() => navigate(`/organizations/${org.id}`)} className="h-8 px-2.5 text-[11px]">Open</Button>
    ) },
  ]

  return (
    <>
      <PageHeader crumb="Dashboard / Organizations" title="Organization management"
        description="Organization records and operating metrics are loaded live from the Organization 1 database." />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Metric icon={Building2} label="Connected organizations" value={directory.data?.count ?? 0} loading={directory.loading} />
        <Metric icon={Package} label="Products" value={stats?.productsCount} loading={overview.loading} />
        <Metric icon={Users} label="Staff" value={stats?.staffCount} loading={overview.loading} />
      </div>

      <FilterBar search={search} onSearch={setSearch} searchPlaceholder="Search organization name or ID…"
        hasFilters={Boolean(search)} onClear={() => setSearch('')} />

      <DataTable columns={columns} rows={rows} loading={directory.loading} error={directory.error}
        onRetry={() => { directory.reload(); overview.reload() }}
        empty={<EmptyState icon={Building2} title={q ? 'No organization matches your search' : 'No Organization 1 record yet'}
          message={q ? 'Try another organization name or ID.' : 'When the Organization 1 database contains its organization record, it will appear here automatically.'} />}
      />
      {overview.error && <p role="status" className="text-[11px] text-ink-muted">Organization data loaded, but some operating totals are unavailable: {overview.error}</p>}
      {sourceRows.length > 0 && sourceRows[0].id !== ORG1_ID && <p className="text-[11px] text-ink-muted">The connected organization record differs from the configured Organization 1 identifier.</p>}
    </>
  )
}
