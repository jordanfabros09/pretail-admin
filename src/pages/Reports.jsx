import { Download, RefreshCw, BadgeDollarSign, CreditCard, Boxes, Truck, TrendingUp } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Card, { CardHeader } from '../components/ui/Card'
import Button from '../components/ui/Button'
import StatCard from '../components/ui/StatCard'
import { Spinner, ErrorState, EmptyState } from '../components/ui/States'
import useQuery from '../hooks/useQuery'
import { companyOrgApi } from '../lib/companyOrgApi'
import { money, moneyCompact, num } from '../lib/format'
import { toCsv, downloadCsv } from '../lib/csv'

function Panel({ query, children }) {
  if (query.loading) return <Spinner />
  if (query.error) return <ErrorState message={query.error} onRetry={query.reload} />
  if (!query.data) return null
  return children(query.data)
}

export default function Reports() {
  const report = useQuery(() => companyOrgApi('reports'), [], { peek: () => companyOrgApi.peek('reports') })
  const data = report.data
  const exportCsv = () => {
    if (!data) return
    const rows = [
      { metric: 'Sales revenue', value: data.sales.amount },
      { metric: 'Gross profit', value: data.sales.profit },
      { metric: 'Sales transactions', value: data.sales.transactions },
      { metric: 'Units sold', value: data.sales.units },
      { metric: 'Inventory units', value: data.inventory.units },
      { metric: 'Inventory value', value: data.inventory.value },
      { metric: 'Low-stock inventory rows', value: data.inventory.low_stock },
      { metric: 'Out-of-stock inventory rows', value: data.inventory.out_of_stock },
      { metric: 'Recorded purchase value', value: data.purchases.amount },
      { metric: 'Units ordered', value: data.purchases.ordered },
      { metric: 'Units received', value: data.purchases.received },
    ]
    downloadCsv(`company-operational-report-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows, [
      { header: 'Metric', value: (r) => r.metric }, { header: 'Value', value: (r) => r.value },
    ]))
  }

  return (
    <>
      <PageHeader crumb="Analytics / Reports" title="Company reports"
        description="Operational totals from connected organization databases. Clothing gross profit is identified as an estimate where historical cost snapshots are unavailable."
        actions={<><Button icon={RefreshCw} onClick={report.reload}>Refresh</Button><Button variant="primary" icon={Download} onClick={exportCsv} disabled={!data}>Export CSV</Button></>} />
      <Panel query={report}>{(r) => {
        const hasSourceData = Number(r.products_count || 0) > 0 || Number(r.sales?.transactions || 0) > 0 || Number(r.inventory?.units || 0) > 0 || Number(r.purchases?.amount || 0) > 0
        if (!hasSourceData) return <EmptyState icon={Boxes} title="No company report data yet" message="Reports populate from live products, inventory, sales, and purchase records in connected organizations." />
        return <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard icon={BadgeDollarSign} tone="green" label="Sales revenue" value={moneyCompact(r.sales.amount)} />
          <StatCard icon={TrendingUp} tone="violet" label={r.sales.profit_is_estimate ? 'Estimated gross profit' : 'Gross profit'} value={moneyCompact(r.sales.profit)} />
          <StatCard icon={CreditCard} label="Transactions" value={num(r.sales.transactions)} badge={`${num(r.sales.units)} units sold`} />
          <StatCard icon={Boxes} tone="amber" label="Inventory units" value={num(r.inventory.units)} badge={money(r.inventory.value, { compact: true })} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-4">
            <CardHeader title="Inventory position" subtitle="Current stock from connected operational inventory records" />
            <dl className="mt-4 grid grid-cols-2 gap-4">
              <div><dt className="text-[11px] text-ink-muted">Inventory value</dt><dd className="mt-1 text-[20px] font-semibold text-ink">{money(r.inventory.value)}</dd></div>
              <div><dt className="text-[11px] text-ink-muted">Inventory units</dt><dd className="mt-1 text-[20px] font-semibold text-ink">{num(r.inventory.units)}</dd></div>
              <div><dt className="text-[11px] text-ink-muted">Low-stock rows</dt><dd className="mt-1 text-[20px] font-semibold text-warning">{num(r.inventory.low_stock)}</dd></div>
              <div><dt className="text-[11px] text-ink-muted">Out-of-stock rows</dt><dd className="mt-1 text-[20px] font-semibold text-danger">{num(r.inventory.out_of_stock)}</dd></div>
            </dl>
          </Card>
          <Card className="p-4">
            <CardHeader title="Purchasing activity" subtitle="Recorded purchase order line totals" />
            <div className="mt-4 flex items-center gap-3"><Truck className="text-brand" size={22} /><div><p className="text-[11px] text-ink-muted">Recorded purchase value</p><p className="text-[22px] font-semibold text-ink">{money(r.purchases.amount)}</p></div></div>
            <div className="mt-4 grid grid-cols-2 gap-4"><div><p className="text-[11px] text-ink-muted">Units ordered</p><p className="text-[18px] font-semibold text-ink">{num(r.purchases.ordered)}</p></div><div><p className="text-[11px] text-ink-muted">Units received</p><p className="text-[18px] font-semibold text-ink">{num(r.purchases.received)}</p></div></div>
          </Card>
        </div>
        <Card className="p-4">
          <CardHeader title="Sales performance" subtitle={r.sales.profit_is_estimate ? 'Gross profit is an estimate using current product cost prices' : 'Totals from operational sales data'} />
          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[['Sales revenue', money(r.sales.amount)], ['Cost amount', money(r.sales.cost)], ['Gross profit', money(r.sales.profit)], ['Quantity sold', num(r.sales.units)]].map(([label, value]) => <div key={label}><p className="text-[11px] text-ink-muted">{label}</p><p className="mt-1 text-[17px] font-semibold text-ink">{value}</p></div>)}
          </div>
        </Card>
      </>
      }}</Panel>
    </>
  )
}
