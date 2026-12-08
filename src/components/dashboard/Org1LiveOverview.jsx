import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, ShoppingCart, Package, Boxes, Wallet, BarChart3 } from 'lucide-react'
import Card, { CardHeader } from '../ui/Card'
import Badge from '../ui/Badge'
import Button from '../ui/Button'
import { org1Supabase, isOrg1SupabaseConfigured } from '../../lib/org1SupabaseClient'

const PAGE_SIZE = 1000
const MAX_ROWS = 50000

async function readAll(table, columns) {
  const rows = []
  for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
    const to = from + PAGE_SIZE - 1
    const { data, error } = await org1Supabase.from(table).select(columns).range(from, to)
    if (error) throw new Error(`${table}: ${error.message}`)
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE_SIZE) return rows
  }
  throw new Error(`${table}: More than ${MAX_ROWS.toLocaleString()} rows. Add server-side aggregation or pagination for this dataset.`)
}

const sum = (rows, field) => rows.reduce((total, row) => total + Number(row[field] ?? 0), 0)
const uniqueCount = (rows, field) => new Set(rows.map((row) => row[field]).filter(Boolean)).size
const number = (value) => Number(value ?? 0).toLocaleString('en-PH', { maximumFractionDigits: 0 })

function money(value, currency = 'PHP') {
  try {
    return new Intl.NumberFormat('en-PH', { style: 'currency', currency: currency || 'PHP', maximumFractionDigits: 2 }).format(Number(value ?? 0))
  } catch {
    return `₱${Number(value ?? 0).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`
  }
}

async function loadOrg1Overview() {
  const organizations = await readAll('organizations', 'id, org_name, currency_code')
  const organization = organizations[0]
  if (!organization?.id) throw new Error('Organization 1 did not return an organization record.')

  // Use the same aggregate views as the Organization 1 Admin dashboard so
  // product, customer, and low-stock counts follow the same business rules.
  const [summaryRows, sales, inventory, purchases, topProducts] = await Promise.all([
    org1Supabase
      .from('v_dashboard_summary')
      .select('organization_id, total_revenue, completed_orders, units_sold, gross_profit, product_count, customer_count, inventory_units, inventory_value, low_stock_count, purchase_spend')
      .eq('organization_id', organization.id)
      .limit(1),
    readAll('fact_sales', 'transaction_id, quantity, sales_amount, profit'),
    readAll('fact_inventory', 'current_stock, threshold, stock_value'),
    readAll('fact_purchases', 'qty_ordered, qty_received, line_total'),
    org1Supabase
      .from('v_top_products')
      .select('product_id, sku, product_name, units_sold, revenue')
      .eq('organization_id', organization.id)
      .order('revenue', { ascending: false })
      .limit(5),
  ])

  if (summaryRows.error) throw new Error(`v_dashboard_summary: ${summaryRows.error.message}`)
  if (topProducts.error) throw new Error(`v_top_products: ${topProducts.error.message}`)
  const summary = summaryRows.data?.[0]
  if (!summary) throw new Error('No dashboard summary was returned for Organization 1.')

  const outOfStock = inventory.filter((row) => Number(row.current_stock ?? 0) <= 0).length

  return {
    organizationName: organization.org_name || 'Organization 1',
    currency: organization.currency_code || 'PHP',
    salesAmount: Number(summary.total_revenue ?? sum(sales, 'sales_amount')),
    grossProfit: Number(summary.gross_profit ?? sum(sales, 'profit')),
    transactionCount: Number(summary.completed_orders ?? uniqueCount(sales, 'transaction_id')),
    salesLines: sales.length,
    productsCount: Number(summary.product_count ?? 0),
    customersCount: Number(summary.customer_count ?? 0),
    inventoryUnits: Number(summary.inventory_units ?? sum(inventory, 'current_stock')),
    inventoryValue: Number(summary.inventory_value ?? sum(inventory, 'stock_value')),
    lowStock: Number(summary.low_stock_count ?? 0),
    outOfStock,
    purchaseAmount: Number(summary.purchase_spend ?? sum(purchases, 'line_total')),
    unitsOrdered: sum(purchases, 'qty_ordered'),
    unitsReceived: sum(purchases, 'qty_received'),
    topProducts: (topProducts.data ?? []).map((product) => ({
      product_key: product.product_id,
      product_name: product.product_name || product.sku || 'Unnamed product',
      units: Number(product.units_sold ?? 0),
      revenue: Number(product.revenue ?? 0),
    })),
  }
}

function Metric({ icon: Icon, label, value, note }) {
  return (
    <Card className="flex min-w-0 flex-col gap-2 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-ink-muted">{label}</span>
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-wash text-brand"><Icon size={16} /></span>
      </div>
      <p className="break-words text-[21px] font-semibold leading-tight text-ink">{value}</p>
      {note && <p className="text-[10px] text-ink-muted">{note}</p>}
    </Card>
  )
}

export default function Org1LiveOverview() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [lastUpdated, setLastUpdated] = useState(null)

  const refresh = useCallback(async () => {
    if (!isOrg1SupabaseConfigured || !org1Supabase) {
      setError('Organization 1 is not configured. Add its VITE_ORG1_SUPABASE_URL and VITE_ORG1_SUPABASE_ANON_KEY variables.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const result = await loadOrg1Overview()
      setData(result)
      setLastUpdated(new Date())
    } catch (cause) {
      setError(cause?.message || 'Unable to load Organization 1 dashboard data.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const maxRevenue = useMemo(() => Math.max(1, ...(data?.topProducts ?? []).map((product) => product.revenue)), [data])

  return (
    <section className="mb-6 space-y-3" aria-labelledby="org1-live-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 id="org1-live-heading" className="text-[16px] font-bold text-ink">Organization 1 · Live overview</h2>
            <Badge tone={data ? 'success' : error ? 'danger' : 'neutral'}>{data ? 'Live data' : error ? 'Load failed' : 'Loading'}</Badge>
          </div>
          <p className="text-[11px] text-ink-muted">{data?.organizationName || 'Reading directly from the separate Organization 1 Supabase project'}</p>
        </div>
        <Button variant="secondary" icon={RefreshCw} loading={loading} onClick={refresh}>{loading ? 'Refreshing…' : 'Refresh data'}</Button>
      </div>

      {error && <div role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-[12px] text-danger">{error}</div>}

      {!data && loading && <Card className="p-5"><p className="text-[12px] text-ink-muted">Loading Organization 1 sales, inventory, purchases, and product data…</p></Card>}

      {data && <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <Metric icon={Wallet} label="Recorded sales" value={money(data.salesAmount, data.currency)} note="Sum of fact_sales.sales_amount" />
          <Metric icon={ShoppingCart} label="Transactions" value={number(data.transactionCount)} note={`${number(data.salesLines)} sales lines`} />
          <Metric icon={Package} label="Active products" value={number(data.productsCount)} note="Same count as Organization 1 Admin" />
          <Metric icon={ShoppingCart} label="Customers" value={number(data.customersCount)} note="Active registered customers" />
          <Metric icon={Boxes} label="Inventory units" value={number(data.inventoryUnits)} note={`${number(data.lowStock)} low-stock alerts · ${number(data.outOfStock)} out-of-stock inventory rows`} />
        </div>

        <div className="grid gap-3 lg:grid-cols-3">
          <Card className="p-4">
            <CardHeader title="Inventory value" subtitle="Current value from fact_inventory" />
            <p className="mt-3 text-[21px] font-semibold text-ink">{money(data.inventoryValue, data.currency)}</p>
            <div className="mt-3 flex flex-wrap gap-2"><Badge tone="warning">{number(data.lowStock)} low stock</Badge><Badge tone="danger">{number(data.outOfStock)} out of stock</Badge></div>
          </Card>
          <Card className="p-4">
            <CardHeader title="Purchases" subtitle="Recorded purchase order line totals" />
            <p className="mt-3 text-[21px] font-semibold text-ink">{money(data.purchaseAmount, data.currency)}</p>
            <p className="mt-2 text-[11px] text-ink-muted">{number(data.unitsReceived)} received of {number(data.unitsOrdered)} units ordered</p>
          </Card>
          <Card className="p-4">
            <CardHeader title="Gross profit" subtitle="Sum of fact_sales.profit" />
            <p className="mt-3 text-[21px] font-semibold text-ink">{money(data.grossProfit, data.currency)}</p>
            <p className="mt-2 text-[11px] text-ink-muted">Calculated from the analytics fact table</p>
          </Card>
        </div>

        <Card className="p-4">
          <CardHeader title="Top-selling products" subtitle="Same Organization 1 ranking and revenue figures" action={<span className="text-[10px] text-ink-muted"><BarChart3 size={12} className="mr-1 inline" />Top 5</span>} />
          {data.topProducts.length === 0 ? <p className="py-5 text-center text-[12px] text-ink-muted">No product sales found in the analytics table.</p> : (
            <ol className="mt-4 space-y-3">
              {data.topProducts.map((product, index) => (
                <li key={product.product_key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
                  <div className="flex min-w-0 items-center gap-2"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-brand-wash text-[11px] font-semibold text-brand">{index + 1}</span><span className="truncate text-[12px] text-ink">{product.product_name}</span></div>
                  <strong className="text-[12px] text-ink">{money(product.revenue, data.currency)}</strong>
                  <div className="col-span-2 ml-8 h-2 overflow-hidden rounded-full bg-surface"><div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(2, (product.revenue / maxRevenue) * 100)}%` }} /></div>
                  <span className="col-span-2 ml-8 text-[10px] text-ink-muted">{number(product.units)} units sold</span>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <p className="text-right text-[10px] text-ink-muted">{lastUpdated ? `Last refreshed ${lastUpdated.toLocaleTimeString()}` : ''} · Data is read directly from Organization 1.</p>
      </>}
      <p className="text-[10px] text-ink-muted">Product, customer, low-stock, and top-product figures use the same summary views as the Organization 1 Admin dashboard. Sales and inventory totals are read from Organization 1 analytics data.</p>
    </section>
  )
}
