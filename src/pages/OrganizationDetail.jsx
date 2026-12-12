import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChevronRight, Building2, Package, Users, ContactRound, BadgeDollarSign, FileText, Boxes, Truck, ClipboardList, History } from 'lucide-react'
import Card, { CardHeader } from '../components/ui/Card'
import Button from '../components/ui/Button'
import Badge from '../components/ui/Badge'
import Tabs from '../components/ui/Tabs'
import DataTable from '../components/ui/DataTable'
import { EmptyState, ErrorState, Spinner } from '../components/ui/States'
import SalesBars from '../components/charts/SalesBars'
import useQuery from '../hooks/useQuery'
import { companyOrgApi } from '../lib/companyOrgApi'
import { org1Api } from '../lib/org1Api'
import { org2Api } from '../lib/org2Api'
import { overviewCalls } from '../lib/prefetchOrganization'
import { toCsv, downloadCsv } from '../lib/csv'
import { formatShortDateTime, money, moneyCompact, num } from '../lib/format'
import { StockBadge } from '../components/ui/Badges'

const BASE_TABS = ['Overview', 'Products', 'Staff', 'Customers', 'Suppliers', 'Transactions', 'Inventory', 'Reports']
const CLOTHING_TABS = [...BASE_TABS, 'Purchases', 'Activity']
const today = () => new Date().toISOString().slice(0, 10)
const listData = (response) => Array.isArray(response?.data) ? response.data : []

function Metric({ icon: Icon, label, value, note }) {
  return (
    <Card className="flex flex-col gap-1.5 p-4">
      <div className="flex items-center justify-between text-[11px] text-ink-muted">{label}<Icon size={16} className="text-brand" /></div>
      <p className="text-[22px] leading-none text-ink">{value}</p>
      {note && <p className="text-[10px] text-ink-muted">{note}</p>}
    </Card>
  )
}

export default function OrganizationDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [tab, setTab] = useState('Overview')

  // The directory is usually already cached (Organizations page / Dashboard), so the page can open instantly.
  const peekDirectory = () => {
    const joined = companyOrgApi.peek('organizations')
    if (joined) return joined
    const electronics = org1Api.peek('organizations')
    const clothing = org2Api.peek('organizations')
    if (!electronics || !clothing) return undefined
    const tag = (response, source) => listData(response).map((item) => ({ ...item, source }))
    return { data: [...tag(electronics, 'organization_1'), ...tag(clothing, 'organization_2')] }
  }
  const directory = useQuery(() => companyOrgApi('organizations'), [], { peek: peekDirectory })
  const organization = listData(directory.data).find((item) => item.id === id)
  const sourceKey = organization?.source || null
  const dataApi = sourceKey === 'organization_1' ? org1Api : sourceKey === 'organization_2' ? org2Api : null
  const tabs = sourceKey === 'organization_2' ? CLOTHING_TABS : BASE_TABS

  // Only the tabs a person has actually opened load their data. Once opened, a tab stays loaded,
  // and anything already cached (or prefetched from the list) shows immediately.
  const [visited, setVisited] = useState(() => new Set(['Overview']))
  const openTab = (name) => { setTab(name); setVisited((prev) => (prev.has(name) ? prev : new Set(prev).add(name))) }
  const needs = (...names) => Boolean(dataApi) && names.some((name) => visited.has(name))
  const call = (resource, params) => ({
    loader: () => dataApi ? dataApi(resource, params) : Promise.resolve(null),
    peek: () => dataApi ? dataApi.peek(resource, params) : undefined,
  })
  const [overviewCall, yearCall, inventoryCall, transactionsCall] = overviewCalls().map(([resource, params]) => call(resource, params))

  const overview = useQuery(overviewCall.loader, [id, sourceKey], { peek: overviewCall.peek, enabled: needs('Overview') })
  const yearTransactions = useQuery(yearCall.loader, [id, sourceKey], { peek: yearCall.peek, enabled: needs('Overview') })
  const inventory = useQuery(inventoryCall.loader, [id, sourceKey], { peek: inventoryCall.peek, enabled: needs('Overview', 'Inventory') })
  const transactions = useQuery(transactionsCall.loader, [id, sourceKey], { peek: transactionsCall.peek, enabled: needs('Overview', 'Transactions') })
  const productsCall = call('products', { page: 1, limit: 100 })
  const products = useQuery(productsCall.loader, [id, sourceKey], { peek: productsCall.peek, enabled: needs('Products') })
  const staffCall = call('staff', { page: 1, limit: 100 })
  const staff = useQuery(staffCall.loader, [id, sourceKey], { peek: staffCall.peek, enabled: needs('Staff') })
  const customersCall = call('customers', { page: 1, limit: 100 })
  const customers = useQuery(customersCall.loader, [id, sourceKey], { peek: customersCall.peek, enabled: needs('Customers') })
  const suppliersCall = call('suppliers', { page: 1, limit: 100 })
  const suppliers = useQuery(suppliersCall.loader, [id, sourceKey], { peek: suppliersCall.peek, enabled: needs('Suppliers') })
  const reportsCall = call('reports')
  const reports = useQuery(reportsCall.loader, [id, sourceKey], { peek: reportsCall.peek, enabled: needs('Reports') })
  const isClothing = sourceKey === 'organization_2'
  const purchasesCall = { loader: () => org2Api('purchases', { page: 1, limit: 100 }), peek: () => org2Api.peek('purchases', { page: 1, limit: 100 }) }
  const purchases = useQuery(purchasesCall.loader, [id, sourceKey], { peek: purchasesCall.peek, enabled: isClothing && visited.has('Purchases') })
  const activityCall = { loader: () => org2Api('activity', { page: 1, limit: 100 }), peek: () => org2Api.peek('activity', { page: 1, limit: 100 }) }
  const activity = useQuery(activityCall.loader, [id, sourceKey], { peek: activityCall.peek, enabled: isClothing && visited.has('Activity') })

  useEffect(() => {
    if (!tabs.includes(tab)) setTab('Overview')
  }, [sourceKey, tab, tabs])

  const summary = overview.data
  const productRows = listData(products.data)
  const staffRows = listData(staff.data)
  const customerRows = listData(customers.data)
  const supplierRows = listData(suppliers.data)
  const transactionRows = listData(transactions.data)
  const inventoryRows = listData(inventory.data)
  const purchaseRows = listData(purchases.data)
  const activityRows = listData(activity.data)
  const monthlyRows = useMemo(() => {
    const sums = new Map()
    for (const row of listData(yearTransactions.data)) {
      if (row.status !== 'completed') continue
      const key = String(row.transaction_date || '').slice(0, 7)
      if (!/^\d{4}-\d{2}$/.test(key)) continue
      sums.set(key, (sums.get(key) || 0) + Number(row.total_amount || 0))
    }
    return Array.from({ length: 8 }, (_, index) => {
      const date = new Date()
      date.setDate(1)
      date.setMonth(date.getMonth() - (7 - index))
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
      return { month: `${key}-01`, net_sales: sums.get(key) || 0 }
    })
  }, [yearTransactions.data])
  const hasSales = listData(yearTransactions.data).some((row) => row.status === 'completed')

  if (directory.loading) return <Spinner label="Loading organization directory…" />
  if (directory.error) return <ErrorState message={directory.error} onRetry={directory.reload} />
  if (!organization) return <EmptyState icon={Building2} title="Organization not found" message="This organization is not present in the connected operational data sources." action={<Button onClick={() => navigate('/organizations')}>Back to organizations</Button>} />
  if (!dataApi) return <ErrorState message="This organization is listed centrally but its operational database is not connected yet." onRetry={() => navigate('/organizations')} />

  const lowStockRows = inventoryRows.filter((row) => ['low_stock', 'out_of_stock'].includes(row.stock_status)).slice(0, 6)
  const generateReport = async () => {
    if (!summary) return
    let r = reports.data
    try { r = r || await dataApi('reports') } catch { return }
    if (!r) return
    const metrics = [
      ['Organization', organization.name], ['Organization ID', organization.id], ['Report date', today()],
      ['Products', summary.productsCount], ['Staff', summary.staffCount], ['Customers', summary.customersCount],
      ['Sales revenue', r.sales?.amount], ['Gross profit', r.sales?.profit], ['Transactions', r.sales?.transactions],
      ['Units sold', r.sales?.units], ['Inventory units', r.inventory?.units], ['Inventory value', r.inventory?.value],
      ['Low-stock rows', r.inventory?.low_stock], ['Out-of-stock rows', r.inventory?.out_of_stock], ['Recorded purchase value', r.purchases?.amount],
    ]
    const parts = [toCsv(metrics, [{ header: 'Metric', value: (row) => row[0] }, { header: 'Value', value: (row) => row[1] }])]
    if (summary.topProducts?.length) parts.push(toCsv(summary.topProducts, [
      { header: 'Top product', value: (row) => row.product_name },
      { header: 'Units sold', value: (row) => row.units },
      { header: 'Revenue', value: (row) => row.revenue },
    ]))
    downloadCsv(`${organization.short_code || 'organization'}-report-${today()}.csv`, parts.join('\r\n\r\n'))
  }

  const productColumns = [
    { key: 'product_code', header: 'Product ID' },
    { key: 'name', header: 'Product', render: (row) => <div className="leading-tight"><p className="text-[12px] font-bold text-ink">{row.name}</p><p className="text-[10px] text-ink-muted">SKU {row.sku || '—'}</p></div> },
    { key: 'category_name', header: 'Category', render: (row) => row.category_name || '—' },
    { key: 'price', header: 'Price', render: (row) => money(row.price) },
    { key: 'stock_quantity', header: 'Stock', render: (row) => num(row.stock_quantity) },
    { key: 'stock_status', header: 'Stock status', render: (row) => <StockBadge status={row.stock_status} /> },
  ]
  const staffColumns = [
    { key: 'staff_code', header: 'Staff ID', render: (row) => row.staff_code || '—' },
    { key: 'full_name', header: 'Name / email', render: (row) => <div className="leading-tight"><p className="text-[12px] text-ink">{row.full_name}</p><p className="text-[10px] text-ink-muted">{row.email || 'No email recorded'}</p></div> },
    { key: 'role', header: 'Role' },
    { key: 'is_active', header: 'Status', render: (row) => <Badge tone={row.is_active ? 'success' : 'neutral'}>{row.is_active ? 'Active' : 'Inactive'}</Badge> },
    { key: 'last_login_at', header: 'Last login', render: (row) => formatShortDateTime(row.last_login_at) },
  ]
  const customerColumns = [
    { key: 'customer_code', header: 'Customer ID' },
    { key: 'full_name', header: 'Customer', render: (row) => <div className="leading-tight"><p className="text-[12px] text-ink">{row.full_name || 'Unnamed customer'}</p><p className="text-[10px] text-ink-muted">{row.email || 'No email recorded'}</p></div> },
    { key: 'purchases', header: 'Purchases', render: (row) => num(row.purchases) },
    { key: 'total_spent', header: 'Total spent', render: (row) => money(row.total_spent) },
    { key: 'last_txn_at', header: 'Last transaction', render: (row) => formatShortDateTime(row.last_txn_at) },
  ]
  const supplierColumns = [
    { key: 'supplier_code', header: 'Supplier ID' }, { key: 'supplier_name', header: 'Supplier' },
    { key: 'contact_person', header: 'Contact', render: (row) => row.contact_person || '—' },
    { key: 'email', header: 'Email', render: (row) => row.email || '—' },
    { key: 'phone', header: 'Phone', render: (row) => row.phone || '—' },
    { key: 'purchase_order_count', header: 'Purchase orders', render: (row) => num(row.purchase_order_count) },
  ]
  const transactionColumns = [
    { key: 'txn_code', header: 'Transaction' },
    { key: 'occurred_at', header: 'Date', render: (row) => formatShortDateTime(row.occurred_at) },
    { key: 'customer_name', header: 'Customer', render: (row) => row.customer_name || 'Walk-in customer' },
    { key: 'first_product', header: 'Product', render: (row) => `${row.first_product || '—'}${row.item_count > 1 ? ` +${row.item_count - 1} more` : ''}` },
    { key: 'total', header: 'Amount', render: (row) => money(row.total) },
    { key: 'payment_method', header: 'Payment', render: (row) => row.payment_method || '—' },
    { key: 'status', header: 'Status', render: (row) => <Badge tone={row.status === 'completed' ? 'success' : row.status === 'pending' ? 'warning' : 'neutral'}>{row.status || '—'}</Badge> },
  ]
  const inventoryColumns = [
    { key: 'name', header: 'Product', render: (row) => <div className="leading-tight"><p className="text-[12px] text-ink">{row.name}</p><p className="text-[10px] text-ink-muted">SKU {row.sku || '—'}</p></div> },
    { key: 'warehouse_name', header: 'Location', render: (row) => row.warehouse_name || row.location || '—' },
    { key: 'stock_quantity', header: 'Current stock', render: (row) => num(row.stock_quantity) },
    { key: 'reorder_threshold', header: 'Threshold', render: (row) => num(row.reorder_threshold) },
    { key: 'stock_status', header: 'Status', render: (row) => <StockBadge status={row.stock_status} /> },
    { key: 'last_movement_at', header: 'Last updated', render: (row) => formatShortDateTime(row.last_movement_at) },
  ]
  const purchaseColumns = [
    { key: 'purchase_order_no', header: 'Purchase order' },
    { key: 'purchase_date', header: 'Date', render: (row) => formatShortDateTime(row.purchase_date) },
    { key: 'supplier_name', header: 'Supplier' },
    { key: 'total_units', header: 'Units', render: (row) => num(row.items?.reduce((sum, item) => sum + Number(item.quantity || 0), 0) || row.total_units) },
    { key: 'total_amount', header: 'Total cost', render: (row) => money(row.total_amount) },
    { key: 'status', header: 'Status', render: (row) => <Badge tone={row.status === 'received' ? 'success' : row.status === 'cancelled' ? 'danger' : 'warning'}>{row.status || '—'}</Badge> },
  ]
  const activityColumns = [
    { key: 'created_at', header: 'Date / time', render: (row) => formatShortDateTime(row.created_at) },
    { key: 'module', header: 'Module', render: (row) => row.module || 'System' },
    { key: 'action', header: 'Activity', render: (row) => row.action || '—' },
    { key: 'actor_name', header: 'Performed by', render: (row) => row.actor_name || '—' },
    { key: 'entity_id', header: 'Record', render: (row) => row.entity_id ? String(row.entity_id).slice(0, 12) : '—' },
  ]

  return (
    <>
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[11px] text-ink-muted">
        <Link to="/organizations" className="hover:text-ink">Organizations</Link><ChevronRight size={12} /><span className="text-brand">{organization.name}</span>
      </nav>

      <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-wash text-brand"><Building2 size={22} /></div>
          <div><div className="flex items-center gap-2"><h1 className="text-[22px] text-ink">{organization.name}</h1><Badge tone="success">Live connected</Badge></div>
            <p className="text-[11px] text-ink-muted">Central ID: {organization.id} · Currency: {organization.currency_code || 'PHP'} · Read-only source</p>
          </div>
        </div>
        <Button variant="primary" icon={FileText} onClick={generateReport} disabled={!summary}>Generate report</Button>
      </Card>

      <Tabs tabs={tabs} value={tab} onChange={openTab} />

      {tab === 'Overview' && (overview.loading ? <Spinner label={`Loading ${organization.name} live data…`} /> : overview.error ? <ErrorState message={overview.error} onRetry={overview.reload} /> : !summary ? <EmptyState icon={Building2} title="No operational summary returned" message="The organization connection is active, but its database did not return a summary." /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric icon={Package} label="Products" value={num(summary.productsCount)} />
            <Metric icon={Users} label="Staff" value={num(summary.staffCount)} />
            <Metric icon={ContactRound} label="Customers" value={num(summary.customersCount)} />
            <Metric icon={BadgeDollarSign} label="Sales revenue" value={moneyCompact(summary.salesAmount)} note={`${num(summary.transactionCount)} completed transactions`} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="flex flex-col gap-3 p-[18px]">
              <CardHeader title={`${organization.name} sales`} subtitle="Monthly completed sales · current year" />
              {yearTransactions.loading ? <Spinner /> : yearTransactions.error ? <ErrorState message={yearTransactions.error} onRetry={yearTransactions.reload} /> : hasSales ? <SalesBars data={monthlyRows} height={190} /> : <EmptyState icon={BadgeDollarSign} title="No completed sales yet" message="The monthly sales chart will appear when completed transactions are recorded." />}
            </Card>
            <Card className="flex flex-col gap-3 p-[18px]">
              <CardHeader title="Inventory alerts" subtitle="Items at or below their reorder thresholds" />
              {inventory.loading ? <Spinner /> : inventory.error ? <ErrorState message={inventory.error} onRetry={inventory.reload} /> : lowStockRows.length ? <ul className="divide-y divide-line">{lowStockRows.map((row) => <li key={row.id} className="flex items-center justify-between gap-2 py-2 text-[11px]"><span className="truncate text-ink-2">{row.name}</span><Badge tone={row.stock_status === 'out_of_stock' ? 'danger' : 'warning'}>{num(row.stock_quantity)} / {num(row.reorder_threshold)}</Badge></li>)}</ul> : <EmptyState icon={Boxes} title="No stock alerts" message="Low-stock and out-of-stock products will appear here when recorded." />}
            </Card>
          </div>
          <Card className="flex flex-col gap-3 p-[18px]">
            <CardHeader title="Recent transactions" subtitle={`Latest sales from ${organization.name}`} action={<Link to="/transactions" className="text-[11px] text-brand hover:underline">Open transactions</Link>} />
            <DataTable columns={transactionColumns} rows={transactionRows.slice(0, 5)} loading={transactions.loading} error={transactions.error} onRetry={transactions.reload} empty={<EmptyState icon={BadgeDollarSign} title="No transactions yet" message="New organization transactions will appear here automatically." />} />
          </Card>
        </>
      ))}

      {tab === 'Products' && <DataTable columns={productColumns} rows={productRows} loading={products.loading} error={products.error} onRetry={products.reload} empty={<EmptyState icon={Package} title="No products yet" message="Product records will appear here when added to the organization's catalog." />} />}
      {tab === 'Staff' && <DataTable columns={staffColumns} rows={staffRows} loading={staff.loading} error={staff.error} onRetry={staff.reload} empty={<EmptyState icon={Users} title="No staff yet" message="Staff records will appear here when they are added to this organization." />} />}
      {tab === 'Customers' && <DataTable columns={customerColumns} rows={customerRows} loading={customers.loading} error={customers.error} onRetry={customers.reload} empty={<EmptyState icon={ContactRound} title="No customers yet" message="Customer records will appear here when they are added to this organization." />} />}
      {tab === 'Suppliers' && <DataTable columns={supplierColumns} rows={supplierRows} loading={suppliers.loading} error={suppliers.error} onRetry={suppliers.reload} empty={<EmptyState icon={Truck} title="No suppliers yet" message="Supplier records will appear here when they are added to this organization." />} />}
      {tab === 'Transactions' && <DataTable columns={transactionColumns} rows={transactionRows} loading={transactions.loading} error={transactions.error} onRetry={transactions.reload} empty={<EmptyState icon={BadgeDollarSign} title="No transactions yet" message="Sales transactions will appear here when available." />} />}
      {tab === 'Inventory' && <DataTable columns={inventoryColumns} rows={inventoryRows} loading={inventory.loading} error={inventory.error} onRetry={inventory.reload} empty={<EmptyState icon={Boxes} title="No inventory records yet" message="Inventory records will appear here when available." />} />}
      {tab === 'Purchases' && <DataTable columns={purchaseColumns} rows={purchaseRows} loading={purchases.loading} error={purchases.error} onRetry={purchases.reload} empty={<EmptyState icon={ClipboardList} title="No purchase orders yet" message="Clothing purchase orders will appear here when recorded." />} />}
      {tab === 'Activity' && <DataTable columns={activityColumns} rows={activityRows} loading={activity.loading} error={activity.error} onRetry={activity.reload} empty={<EmptyState icon={History} title="No activity records yet" message="Audit events and stock movements will appear here when recorded." />} />}
      {tab === 'Reports' && (
        <>
          {reports.loading ? <Spinner /> : reports.error ? <ErrorState message={reports.error} onRetry={reports.reload} /> : reports.data ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="flex flex-col gap-3 p-[18px]">
                <CardHeader title="Sales performance" subtitle={reports.data.sales?.profit_is_estimate ? 'Gross profit is estimated using current product cost prices' : 'Live operational sales totals'} />
                <div className="grid grid-cols-2 gap-4">{[['Revenue', money(reports.data.sales?.amount)], ['Gross profit', money(reports.data.sales?.profit)], ['Transactions', num(reports.data.sales?.transactions)], ['Units sold', num(reports.data.sales?.units)]].map(([label, value]) => <div key={label}><p className="text-[11px] text-ink-muted">{label}</p><p className="mt-1 text-[18px] font-semibold text-ink">{value}</p></div>)}</div>
              </Card>
              <Card className="flex flex-col gap-3 p-[18px]">
                <CardHeader title="Inventory and purchasing" subtitle="Current organization records" />
                <div className="grid grid-cols-2 gap-4">{[['Inventory units', num(reports.data.inventory?.units)], ['Inventory value', money(reports.data.inventory?.value)], ['Low-stock rows', num(reports.data.inventory?.low_stock)], ['Out of stock', num(reports.data.inventory?.out_of_stock)], ['Recorded purchase value', money(reports.data.purchases?.amount)], ['Units received', num(reports.data.purchases?.received)]].map(([label, value]) => <div key={label}><p className="text-[11px] text-ink-muted">{label}</p><p className="mt-1 text-[16px] font-semibold text-ink">{value}</p></div>)}</div>
              </Card>
              <Card className="flex flex-col gap-3 p-[18px] lg:col-span-2">
                <CardHeader title="Top products" subtitle="Ranked by recorded sales revenue" />
                {summary?.topProducts?.length ? <ol className="divide-y divide-line">{summary.topProducts.map((product, index) => <li key={product.product_key || product.product_key === 0 ? product.product_key : index} className="flex items-center justify-between gap-3 py-2.5 text-[12px]"><span><b className="mr-2 text-brand">#{index + 1}</b>{product.product_name}</span><span className="text-right"><b>{money(product.revenue)}</b><span className="ml-3 text-ink-muted">{num(product.units)} units</span></span></li>)}</ol> : <EmptyState icon={Package} title="No product sales yet" message="Top products will appear when sales are recorded." />}
              </Card>
            </div>
          ) : <EmptyState icon={Truck} title="No report data yet" message="Operational reporting data will appear here when available." />}
        </>
      )}
    </>
  )
}
