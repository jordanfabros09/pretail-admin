import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Pencil, Power, PowerOff, Cpu, Shirt, Armchair, Building2, ExternalLink } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Button from '../components/ui/Button'
import DataTable from '../components/ui/DataTable'
import Pagination from '../components/ui/Pagination'
import FilterBar from '../components/ui/FilterBar'
import RowMenu from '../components/ui/RowMenu'
import { ActiveBadge } from '../components/ui/Badges'
import { ConfirmDialog } from '../components/ui/Modal'
import { Field, Select } from '../components/ui/Field'
import { EmptyState } from '../components/ui/States'
import OrgFormModal from '../components/OrgFormModal'
import { useToast } from '../components/ui/Toast'
import useQuery from '../hooks/useQuery'
import useDebounce from '../hooks/useDebounce'
import { supabase } from '../lib/supabaseClient'
import { dbMessage, unwrap } from '../lib/db'
import { num } from '../lib/format'

const PAGE = 10
const ICONS = { EL: Cpu, CL: Shirt, FU: Armchair }

export default function Organizations() {
  const navigate = useNavigate()
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [sort, setSort] = useState('name')
  const [page, setPage] = useState(1)
  const [formOrg, setFormOrg] = useState(undefined)        // undefined = closed, null = add, object = edit
  const [toToggle, setToToggle] = useState(null)
  const [busy, setBusy] = useState(false)
  const q = useDebounce(search)

  const { data, loading, error, reload } = useQuery(async () => unwrap(await supabase.from('v_organizations').select('*').order('name')), [])

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (data ?? [])
      .filter((o) => (status === 'all' || (status === 'active') === o.is_active))
      .filter((o) => !t || [o.name, o.org_code, o.manager_name, o.manager_email].some((v) => v?.toLowerCase().includes(t)))
      .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : Number(b[sort]) - Number(a[sort]))
  }, [data, q, status, sort])
  const pageRows = rows.slice((page - 1) * PAGE, page * PAGE)
  const hasFilters = Boolean(search || status !== 'all' || sort !== 'name')

  const toggleActive = async () => {
    setBusy(true)
    try {
      unwrap(await supabase.from('organizations').update({ is_active: !toToggle.is_active }).eq('id', toToggle.id))
      toast.success(toToggle.is_active ? 'Organization deactivated' : 'Organization reactivated', `${toToggle.name} was updated and logged.`)
      setToToggle(null); reload()
    } catch (e) { toast.error('Couldn’t update the organization', dbMessage(e)) }
    finally { setBusy(false) }
  }

  const columns = [
    { key: 'name', header: 'Organization', render: (o) => {
      const Icon = ICONS[o.short_code] ?? Building2
      return (<div className="flex items-center gap-2.5"><div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-wash text-brand"><Icon size={15} /></div>
        <div className="leading-tight"><p className="text-[12px] font-bold text-ink">{o.name}</p><p className="text-[10px] text-ink-muted">{o.org_code}</p></div></div>)
    } },
    { key: 'manager', header: 'Manager', render: (o) => o.manager_name ? `${o.manager_name} · ${o.manager_email}` : <span className="text-ink-faint">Not assigned</span> },
    { key: 'product_count', header: 'Products', render: (o) => num(o.product_count) },
    { key: 'staff_count', header: 'Staff', render: (o) => num(o.staff_count) },
    { key: 'is_active', header: 'Status', render: (o) => <ActiveBadge active={o.is_active} /> },
    { key: 'actions', header: 'Actions', render: (o) => (
      <div className="flex items-center gap-1">
        <Button icon={ExternalLink} onClick={() => navigate(`/organizations/${o.id}`)} className="h-8 px-2.5 text-[11px]">Open</Button>
        <RowMenu items={[
          { label: 'Edit', icon: Pencil, onClick: () => setFormOrg(o) },
          o.is_active ? { label: 'Deactivate', icon: PowerOff, danger: true, onClick: () => setToToggle(o) } : { label: 'Reactivate', icon: Power, onClick: () => setToToggle(o) },
        ]} />
      </div>) },
  ]

  return (
    <>
      <PageHeader crumb="Dashboard / Organizations" title="Organizations management"
        description="Manage business units, assign managers, and monitor their operating status."
        actions={<Button variant="primary" icon={Plus} onClick={() => setFormOrg(null)}>Add organization</Button>} />

      <FilterBar search={search} onSearch={(v) => { setSearch(v); setPage(1) }} searchPlaceholder="Search by name or ID…"
        selects={[{ label: 'Status', value: status, onChange: (v) => { setStatus(v); setPage(1) }, options: [['all', 'All statuses'], ['active', 'Active'], ['inactive', 'Inactive']] }]}
        hasFilters={hasFilters} onClear={() => { setSearch(''); setStatus('all'); setSort('name'); setPage(1) }}
        extra={<div className="w-48"><Field label="Sort by" htmlFor="sort"><Select id="sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="name">Name</option><option value="product_count">Most products</option><option value="staff_count">Most staff</option></Select></Field></div>} />

      <DataTable columns={columns} rows={pageRows} loading={loading} error={error} onRetry={reload}
        empty={<EmptyState icon={Building2} title={hasFilters ? 'No organizations match your filters' : 'No organizations yet'}
          message={status === 'inactive' ? 'Deactivated organizations will appear in this filtered view.' : 'Add your first organization to get started.'} />}
        footer={<Pagination page={page} pageSize={PAGE} total={rows.length} onPage={setPage} />} />

      <OrgFormModal open={formOrg !== undefined} org={formOrg ?? undefined} onClose={() => setFormOrg(undefined)} onSaved={reload} />
      <ConfirmDialog open={Boolean(toToggle)} onClose={() => setToToggle(null)} loading={busy} onConfirm={toggleActive}
        title={toToggle?.is_active ? `Deactivate ${toToggle?.name}?` : `Reactivate ${toToggle?.name}?`}
        description={toToggle?.is_active ? 'New sales will be blocked. Existing data stays available in reports and the audit log.' : 'New sales and staff access will resume.'}
        impact={toToggle?.is_active ? `${num(toToggle.product_count)} products, ${num(toToggle.staff_count)} staff accounts, and ${num(toToggle.inventory_units)} inventory units are linked to ${toToggle.name}.` : null}
        confirmLabel={toToggle?.is_active ? 'Deactivate' : 'Reactivate'} />
    </>
  )
}
