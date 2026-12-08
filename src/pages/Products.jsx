import { useState } from 'react'
import { Upload, Plus, Eye, Pencil, Power, PowerOff, Package } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Button from '../components/ui/Button'
import DataTable from '../components/ui/DataTable'
import Pagination from '../components/ui/Pagination'
import FilterBar from '../components/ui/FilterBar'
import RowMenu from '../components/ui/RowMenu'
import { ProductStatusBadge } from '../components/ui/Badges'
import { ConfirmDialog } from '../components/ui/Modal'
import { Field, Select } from '../components/ui/Field'
import { EmptyState } from '../components/ui/States'
import ProductFormModal from '../components/ProductFormModal'
import ProductDetailModal from '../components/ProductDetailModal'
import ImportProductsModal from '../components/ImportProductsModal'
import { useToast } from '../components/ui/Toast'
import useQuery from '../hooks/useQuery'
import useDebounce from '../hooks/useDebounce'
import { supabase } from '../lib/supabaseClient'
import { cleanSearch, dbMessage, unwrap } from '../lib/db'
import { formatDate, money, num } from '../lib/format'

const PAGE = 10

export default function Products() {
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [org, setOrg] = useState('all')
  const [stock, setStock] = useState('all')
  const [lifecycle, setLifecycle] = useState('active')
  const [page, setPage] = useState(1)
  const [formProduct, setFormProduct] = useState(undefined)
  const [viewProduct, setViewProduct] = useState(null)
  const [toToggle, setToToggle] = useState(null)
  const [importing, setImporting] = useState(false)
  const [busy, setBusy] = useState(false)
  const q = useDebounce(cleanSearch(search))

  const orgs = useQuery(async () => unwrap(await supabase.from('organizations').select('id,name').order('name')), [])
  const cats = useQuery(async () => unwrap(await supabase.from('categories').select('name').order('name')), [])
  const categoryNames = [...new Set((cats.data ?? []).map((c) => c.name))]

  const list = useQuery(async () => {
    let query = supabase.from('v_products').select('*', { count: 'exact' })
    if (q) query = query.or(`name.ilike.%${q}%,sku.ilike.%${q}%,product_code.ilike.%${q}%`)
    if (category !== 'all') query = query.eq('category_name', category)
    if (org !== 'all') query = query.eq('organization_id', org)
    if (stock !== 'all') query = query.eq('stock_status', stock)
    if (lifecycle !== 'all') query = query.eq('is_active', lifecycle === 'active')
    return unwrap(await query.order('created_at', { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1))
  }, [q, category, org, stock, lifecycle, page])

  const reset = () => { setSearch(''); setCategory('all'); setOrg('all'); setStock('all'); setLifecycle('active'); setPage(1) }
  const hasFilters = Boolean(search || category !== 'all' || org !== 'all' || stock !== 'all' || lifecycle !== 'active')
  const change = (setter) => (v) => { setter(v); setPage(1) }

  const toggle = async () => {
    setBusy(true)
    try {
      unwrap(await supabase.from('products').update({ is_active: !toToggle.is_active }).eq('id', toToggle.id))
      toast.success(toToggle.is_active ? 'Product deactivated' : 'Product reactivated', `${toToggle.name} was updated.`)
      setToToggle(null); list.reload()
    } catch (e) { toast.error('Couldn’t update the product', dbMessage(e)) }
    finally { setBusy(false) }
  }

  const columns = [
    { key: 'product_code', header: 'Product ID' },
    { key: 'name', header: 'Product name', render: (p) => <div className="leading-tight"><p className="text-[12px] font-bold text-ink">{p.name}</p><p className="text-[10px] text-ink-muted">SKU {p.sku}</p></div> },
    { key: 'org', header: 'Organization / category', render: (p) => `${p.organization_name}${p.category_name ? ` · ${p.category_name}` : ''}` },
    { key: 'price', header: 'Price', render: (p) => money(p.price) },
    { key: 'stock_quantity', header: 'Stock', render: (p) => num(p.stock_quantity) },
    { key: 'status', header: 'Status', render: (p) => <ProductStatusBadge product={p} /> },
    { key: 'created_at', header: 'Date added', render: (p) => formatDate(p.created_at) },
    { key: 'actions', header: 'Actions', render: (p) => (
      <div className="flex items-center gap-0.5">
        <button aria-label={`View ${p.name}`} onClick={() => setViewProduct(p)} className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink"><Eye size={15} /></button>
        <button aria-label={`Edit ${p.name}`} onClick={() => setFormProduct(p)} className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink"><Pencil size={15} /></button>
        <RowMenu items={[p.is_active ? { label: 'Deactivate', icon: PowerOff, danger: true, onClick: () => setToToggle(p) } : { label: 'Reactivate', icon: Power, onClick: () => setToToggle(p) }]} />
      </div>) },
  ]

  return (
    <>
      <PageHeader crumb="Catalog / Products" title="Product management"
        description="Maintain the shared product catalog, pricing, availability, and lifecycle status."
        actions={<><Button icon={Upload} onClick={() => setImporting(true)}>Import CSV</Button><Button variant="primary" icon={Plus} onClick={() => setFormProduct(null)}>Add product</Button></>} />

      <FilterBar search={search} onSearch={change(setSearch)} searchPlaceholder="Search by name, SKU or ID…" hasFilters={hasFilters} onClear={reset}
        selects={[
          { label: 'Category', value: category, onChange: change(setCategory), options: [['all', 'All categories'], ...categoryNames.map((n) => [n, n])] },
          { label: 'Organization', value: org, onChange: change(setOrg), options: [['all', 'All organizations'], ...(orgs.data ?? []).map((o) => [o.id, o.name])] },
          { label: 'Stock status', value: stock, onChange: change(setStock), options: [['all', 'All stock statuses'], ['in_stock', 'In stock'], ['low_stock', 'Low stock'], ['out_of_stock', 'Out of stock']] },
        ]}
        extra={<div className="w-48"><Field label="Lifecycle" htmlFor="life"><Select id="life" value={lifecycle} onChange={(e) => change(setLifecycle)(e.target.value)}>
          <option value="active">Active products</option><option value="inactive">Inactive / discontinued</option><option value="all">All products</option></Select></Field></div>} />

      <DataTable columns={columns} rows={list.data?.data} loading={list.loading} error={list.error} onRetry={list.reload}
        empty={<EmptyState icon={Package} title={lifecycle === 'inactive' ? 'No discontinued products' : hasFilters ? 'No products match your filters' : 'No products yet'}
          message={lifecycle === 'inactive' ? 'Products marked inactive will be listed here.' : 'Add a product or import a CSV to build your catalog.'}
          action={!hasFilters && <Button variant="primary" icon={Plus} onClick={() => setFormProduct(null)}>Add product</Button>} />}
        footer={<Pagination page={page} pageSize={PAGE} total={list.data?.count ?? 0} onPage={setPage} />} />

      <ProductFormModal open={formProduct !== undefined} product={formProduct ?? undefined} onClose={() => setFormProduct(undefined)} onSaved={list.reload} />
      <ProductDetailModal product={viewProduct} onClose={() => setViewProduct(null)} />
      <ImportProductsModal open={importing} onClose={() => setImporting(false)} onImported={() => { list.reload(); cats.reload() }} />
      <ConfirmDialog open={Boolean(toToggle)} onClose={() => setToToggle(null)} loading={busy} onConfirm={toggle}
        title={toToggle?.is_active ? `Deactivate ${toToggle?.name}?` : `Reactivate ${toToggle?.name}?`}
        description={toToggle?.is_active ? 'It can no longer be sold. Sales history and stock records are kept.' : 'It can be sold again.'}
        confirmLabel={toToggle?.is_active ? 'Deactivate' : 'Reactivate'} />
    </>
  )
}
