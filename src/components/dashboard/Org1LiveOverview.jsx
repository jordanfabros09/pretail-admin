import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, ShoppingCart, Package, Boxes, Wallet, BarChart3 } from 'lucide-react'
import Card, { CardHeader } from '../ui/Card'
import Badge from '../ui/Badge'
import Button from '../ui/Button'
import { org1Api } from '../../lib/org1Api'

const number = (value) => Number(value ?? 0).toLocaleString('en-PH', { maximumFractionDigits: 0 })
function money(value, currency = 'PHP') {
  try { return new Intl.NumberFormat('en-PH', { style: 'currency', currency: currency || 'PHP', maximumFractionDigits: 2 }).format(Number(value ?? 0)) }
  catch { return `₱${Number(value ?? 0).toLocaleString('en-PH', { maximumFractionDigits: 2 })}` }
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

  const refresh = useCallback(async ({ force = false } = {}) => {
    const cached = force ? undefined : org1Api.peek('overview')
    if (cached) { setData(cached); setLastUpdated(new Date()) }   // show the last answer instantly
    setLoading(!cached)
    setError('')
    try {
      const result = await (force ? org1Api.fresh('overview') : org1Api('overview'))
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
          <p className="text-[11px] text-ink-muted">{data?.organizationName || 'Reading securely from the Organization 1 backend'}</p>
        </div>
        <Button variant="secondary" icon={RefreshCw} loading={loading} onClick={() => refresh({ force: true })}>{loading ? 'Refreshing…' : 'Refresh data'}</Button>
      </div>

      {error && <div role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-[12px] text-danger">{error}</div>}

      {!data && loading && <Card className="p-5"><p className="text-[12px] text-ink-muted">Loading Organization 1 sales, inventory, purchases, and product data…</p></Card>}

      {data && <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <Metric icon={Wallet} label="Recorded sales" value={money(data.salesAmount, data.currency)} note="Sum of fact_sales.sales_amount" />
          <Metric icon={ShoppingCart} label="Transactions" value={number(data.transactionCount)} note={`${number(data.salesLines)} sales lines`} />
          <Metric icon={Package} label="Active products" value={number(data.productsCount)} note="Organization 1 catalog" />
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
        <p className="text-right text-[10px] text-ink-muted">{lastUpdated ? `Last refreshed ${lastUpdated.toLocaleTimeString()}` : ''} · Data is retrieved through the authenticated Super Admin backend.</p>
      </>}
      <p className="text-[10px] text-ink-muted">Product, customer, low-stock, and top-product figures use the same summary views as the Organization 1 Admin dashboard. Sales and inventory totals are read from Organization 1 analytics data.</p>
    </section>
  )
}
