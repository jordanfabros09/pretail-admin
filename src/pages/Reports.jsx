import { useEffect, useMemo, useState } from "react";
import {
  Download,
  RefreshCw,
  BadgeDollarSign,
  CreditCard,
  Boxes,
  Truck,
  TrendingUp,
  AlertTriangle,
  Building2,
  CalendarRange,
} from "lucide-react";
import Tabs from "../components/ui/Tabs";
import ReportsOlap, { normalizeSales } from "../components/ReportsOlap";
import PageHeader from "../components/ui/PageHeader";
import Card, { CardHeader } from "../components/ui/Card";
import Button from "../components/ui/Button";
import StatCard from "../components/ui/StatCard";
import SalesTrend from "../components/charts/SalesTrend";
import ProgressRow from "../components/ui/ProgressRow";
import { Spinner, ErrorState, EmptyState } from "../components/ui/States";
import useQuery from "../hooks/useQuery";
import { companyOrgApi } from "../lib/companyOrgApi";
import { money, moneyCompact, num } from "../lib/format";
import {
  buildMonthlySalesRows,
  firstDayOfMonthOffset,
} from "../lib/monthlySales";
import { localISO } from "../lib/dates";
import { ORG_COLORS } from "../lib/theme";
import { toCsv, downloadCsv } from "../lib/csv";

const sourceNames = {organization_1:"Electronics",organization_2:"Clothing",organization_3:"Furniture"};
const showQuantity = (v) => v == null ? "Not recorded" : num(v);

function MetricBar({ label, value, max, display, tone = "brand" }) {
  const width =
    max > 0 ? Math.max(0, Math.min(100, (Number(value || 0) / max) * 100)) : 0;
  const toneClass =
    tone === "success"
      ? "bg-success"
      : tone === "warning"
        ? "bg-warning"
        : tone === "danger"
          ? "bg-danger"
          : "bg-brand";
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3 text-[11px]">
        <span className="text-ink-muted">{label}</span>
        <b className="text-ink tabular-nums">{display}</b>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface">
        <div
          className={`h-full rounded-full ${toneClass} transition-all duration-700`}
          style={{ width: `${width}%` }}
        />
      </div>
    </div>
  );
}

function Panel({ query, children }) {
  if (query.loading) return <Spinner />;
  if (query.error)
    return <ErrorState message={query.error} onRetry={query.reload} />;
  if (!query.data) return null;
  return children(query.data);
}

export default function Reports() {
  const [months, setMonths] = useState(60);
  const [tab, setTab] = useState("Company Reports");
  const to = localISO();
  const from = firstDayOfMonthOffset(months - 1);
  const report = useQuery(() => companyOrgApi("reports"), [], {
    peek: () => companyOrgApi.peek("reports"),
  });
  const history = useQuery(
    () => companyOrgApi("dashboard-transactions", { from, to, refresh: true }),
    [from, to],
    { peek: () => companyOrgApi.peek("dashboard-transactions", { from, to, refresh: true }) },
  );
  const reloadHistory = history.reload;
  useEffect(() => {
    const timer = setInterval(reloadHistory, 60000);
    return () => clearInterval(timer);
  }, [reloadHistory]);
  const data = report.data;
  const salesRecords = useMemo(() => normalizeSales(history.data?.data), [history.data]);
  const ready = !history.loading && !history.error && !!history.data;
  const salesTotal = ready && salesRecords.every(r => Number.isFinite(r.amount)) ? salesRecords.reduce((sum,r)=>sum+r.amount,0) : null;
  const salesCount = ready ? salesRecords.length : null;
  const monthlyRows = useMemo(() => buildMonthlySalesRows(salesRecords.map(r=>({status:"completed",transaction_date:r.month+"-01",total_amount:r.amount})), months), [salesRecords, months]);
  const monthlyAverage = monthlyRows.length
    ? monthlyRows.reduce((sum, row) => sum + Number(row.net_sales || 0), 0) /
      monthlyRows.length
    : 0;
  const bestMonth = monthlyRows.reduce(
    (best, row) =>
      Number(row.net_sales || 0) > Number(best?.net_sales || 0) ? row : best,
    null,
  );
  const orgRows = useMemo(() => {
    const groups = new Map();
    for (const r of salesRecords) {
      const row = groups.get(r.org) || {organization_id:r.org,organization_name:r.org,net_sales:0,txn_count:0};
      row.net_sales += r.amount;
      row.txn_count++;
      groups.set(r.org,row);
    }
    return [...groups.values()];
  }, [salesRecords]);
  const maxOrgSales = Math.max(
    1,
    ...orgRows.map((row) => Number.isFinite(row.net_sales) ? row.net_sales : 0),
  );
  const exportCsv = () => {
    if (!data) return;
    const rows = [
      { metric: "Selected period sales revenue", value: salesTotal ?? "Unavailable" },
      { metric: "All-time gross profit", value: data.sales.profit },
      { metric: "Selected period sales transactions", value: salesCount ?? "Unavailable" },
      { metric: "All-time units sold", value: data.sales.units },
      { metric: "Inventory units", value: data.inventory.units },
      {
        metric: "Inventory value",
        value:
          data.inventory.value == null
            ? "Not comparable across sources"
            : data.inventory.value,
      },
      {
        metric: "Inventory valuation basis",
        value: data.inventory.value_basis || "Not specified",
      },
      { metric: "Low-stock inventory rows", value: data.inventory.low_stock },
      {
        metric: "Out-of-stock inventory rows",
        value: data.inventory.out_of_stock,
      },
      { metric: "Recorded purchase value", value: data.purchases.amount },
      {
        metric:
          data.purchases.quantity_basis === "mixed_units"
            ? "Purchase quantities"
            : "Units ordered",
        value:
          data.purchases.quantity_basis === "mixed_units"
            ? "See breakdown"
            : data.purchases.ordered,
      },
      {
        metric:
          data.purchases.quantity_basis === "mixed_units"
            ? "Receiving quantities"
            : "Units received",
        value:
          data.purchases.quantity_basis === "mixed_units"
            ? "See breakdown"
            : data.purchases.received,
      },
    ];
    const sections = [
      toCsv(rows, [
        { header: "Metric", value: (r) => r.metric },
        { header: "Value", value: (r) => r.value },
      ]),
    ];
    if (monthlyRows.length)
      sections.push(
        toCsv(monthlyRows, [
          { header: "Month", value: (r) => r.month },
          { header: "Completed sales", value: (r) => r.net_sales },
        ]),
      );
    if (orgRows.length)
      sections.push(
        toCsv(orgRows, [
          { header: "Organization", value: (r) => r.organization_name },
          { header: "Completed sales", value: (r) => r.net_sales },
          { header: "Completed transactions", value: (r) => r.txn_count },
        ]),
      );
    downloadCsv(
      `company-operational-report-${new Date().toISOString().slice(0, 10)}.csv`,
      sections.join("\r\n\r\n"),
    );
  };

  return (
    <>
      <PageHeader
        crumb="Analytics / Reports"
        title="Company reports"
        description="Operational totals from connected organization databases. Metrics not stored by a source organization are identified as unavailable rather than reported as zero."
        actions={
          <>
            <Button icon={RefreshCw} onClick={() => { report.reload(); history.reload(); }}>
              Refresh
            </Button>
            <Button
              variant="primary"
              icon={Download}
              onClick={exportCsv}
              disabled={!data || !ready || tab === "OLAP Analytics"}
            >
              Export CSV
            </Button>
          </>
        }
      />
      {!!history.data?.warnings?.length && <p role="alert" className="text-warning">Partial sales coverage: {history.data.warnings.join(" · ")}</p>}
      <p className="text-ink-muted text-xs">Shared sales period: {from} to {to}. Gross profit, units sold and cost and profit ratios retain their all-time scope.</p>
      <Tabs tabs={["Company Reports", "OLAP Analytics"]} value={tab} onChange={setTab} />
      {tab === "OLAP Analytics" ? <ReportsOlap history={history} from={from} to={to} months={months} setMonths={setMonths} /> : <Panel query={report}>
        {(r) => {
          const hasSourceData =
            Number(r.products_count || 0) > 0 ||
            Number(r.sales?.transactions || 0) > 0 ||
            Number(r.inventory?.units || 0) > 0 ||
            Number(r.purchases?.amount || 0) > 0;
          if (!hasSourceData)
            return (
              <EmptyState
                icon={Boxes}
                title="No company report data yet"
                message="Reports populate from live products, inventory, sales, and purchase records in connected organizations."
              />
            );
          return (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard
                  icon={BadgeDollarSign}
                  tone="green"
                  label="Sales revenue · selected period"
                  value={salesTotal == null ? "Unavailable" : moneyCompact(salesTotal)}
                />
                <StatCard
                  icon={TrendingUp}
                  tone="violet"
                  label={
                    r.sales.profit != null
                      ? r.sales.profit_is_estimate
                        ? "Estimated gross profit"
                        : "Gross profit"
                      : r.sales.partial
                        ? r.sales.partial.is_estimate
                          ? "Estimated gross profit · organizations that record costs"
                          : "Gross profit · organizations that record costs"
                        : "Gross profit"
                  }
                  value={
                    r.sales.profit != null
                      ? moneyCompact(r.sales.profit)
                      : r.sales.partial
                        ? moneyCompact(r.sales.partial.profit)
                        : "Not recorded"
                  }
                  badge={
                    r.sales.profit == null && r.sales.partial
                      ? `${r.sales.partial.sources} of ${r.sales.partial.total_sources} organizations`
                      : undefined
                  }
                />
                <StatCard
                  icon={CreditCard}
                  label="Transactions · selected period"
                  value={salesCount == null ? "Unavailable" : num(salesCount)}
                  badge={`${num(r.sales.units)} units sold · all time`}
                />
                <StatCard
                  icon={Boxes}
                  tone="amber"
                  label="Inventory units"
                  value={num(r.inventory.units)}
                  badge={
                    r.inventory.value == null
                      ? "Mixed valuation basis"
                      : money(r.inventory.value, { compact: true })
                  }
                />
              </div>
              <div className="grid gap-4 xl:grid-cols-[1.65fr_1fr]">
                <Card className="flex min-w-0 flex-col gap-3 p-5">
                  <CardHeader
                    title="Sales trend"
                    subtitle={`Completed sales by month · ${months === 12 ? "1 year" : months === 36 ? "3 years" : "5 years"}`}
                    action={
                      <div className="flex gap-1 rounded-lg border border-line bg-surface p-1">
                        {[12, 36, 60].map((value) => (
                          <button
                            key={value}
                            type="button"
                            aria-pressed={months === value}
                            onClick={() => setMonths(value)}
                            className={`rounded-md px-2.5 py-1 text-[10px] font-bold transition-colors ${months === value ? "bg-brand text-white shadow-sm" : "text-ink-muted hover:bg-panel hover:text-ink"}`}
                          >
                            {value === 12 ? "1Y" : value === 36 ? "3Y" : "5Y"}
                          </button>
                        ))}
                      </div>
                    }
                  />
                  {history.loading ? (
                    <Spinner label="Loading monthly sales history…" />
                  ) : history.error ? (
                    <ErrorState
                      message={history.error}
                      onRetry={history.reload}
                    />
                  ) : (
                    <>
                      <div className="flex flex-wrap items-end justify-between gap-3">
                        <div>
                          <p className="text-[25px] font-bold leading-none tracking-tight text-ink">
                            {money(monthlyRows.at(-1)?.net_sales || 0)}
                          </p>
                          <p className="mt-1 text-[10px] text-ink-muted">
                            Latest month
                          </p>
                        </div>
                        <div className="flex gap-5">
                          <div>
                            <p className="text-[10px] text-ink-muted">
                              Monthly average
                            </p>
                            <b className="text-[13px] text-ink">
                              {moneyCompact(monthlyAverage)}
                            </b>
                          </div>
                          <div>
                            <p className="text-[10px] text-ink-muted">
                              Best month
                            </p>
                            <b className="text-[13px] text-ink">
                              {bestMonth
                                ? moneyCompact(bestMonth.net_sales)
                                : "—"}
                            </b>
                          </div>
                        </div>
                      </div>
                      <SalesTrend data={monthlyRows} height={220} />
                    </>
                  )}
                </Card>
                <Card className="flex min-w-0 flex-col gap-4 p-5">
                  <CardHeader
                    title="Organization comparison"
                    subtitle="Completed sales for the selected trend period"
                  />
                  {history.loading ? (
                    <Spinner />
                  ) : history.error ? (
                    <ErrorState
                      message={history.error}
                      onRetry={history.reload}
                    />
                  ) : orgRows.length ? (
                    orgRows.map((row, index) => (
                      <ProgressRow
                        key={row.organization_id}
                        label={row.organization_name}
                        value={Number.isFinite(row.net_sales) ? moneyCompact(row.net_sales) : "Unavailable"}
                        pct={Number.isFinite(row.net_sales) ? (row.net_sales / maxOrgSales) * 100 : 0}
                        color={ORG_COLORS[index % ORG_COLORS.length]}
                      />
                    ))
                  ) : (
                    <EmptyState
                      icon={Building2}
                      title="No organization sales"
                      message="Connected sources will appear here once completed transactions are recorded."
                    />
                  )}
                  <div className="mt-auto rounded-lg bg-surface px-3 py-2 text-[10px] text-ink-muted">
                    <CalendarRange size={12} className="mr-1 inline" /> Sales revenue and transaction count use the selected period, matching OLAP. Profit, units sold, inventory and purchases retain their original scope.
                  </div>
                </Card>
              </div>
              <div className="grid gap-4 xl:grid-cols-2">
                <Card className="flex flex-col gap-4 p-5">
                  <CardHeader
                    title="Inventory position"
                    subtitle={
                      r.inventory.value_basis === "mixed"
                        ? "Valuation basis differs by organization (cost price or selling price)."
                        : r.inventory.value_basis === "selling_price"
                          ? "Furniture inventory uses selling prices because cost prices are not stored."
                          : "Current stock from connected operational inventory records."
                    }
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl bg-surface p-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                        Inventory value
                      </p>
                      <p className="mt-1 text-[20px] font-bold tracking-tight text-ink">
                        {r.inventory.value == null
                          ? "See breakdown below"
                          : money(r.inventory.value)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-surface p-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                        Units on hand
                      </p>
                      <p className="mt-1 text-[20px] font-bold tracking-tight text-ink">
                        {num(r.inventory.units)}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="flex items-center gap-2.5 rounded-xl border border-warning/25 p-3">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-warning-soft text-warning">
                        <AlertTriangle size={16} />
                      </span>
                      <div>
                        <p className="text-[18px] font-bold text-ink">
                          {num(r.inventory.low_stock)}
                        </p>
                        <p className="text-[10px] text-ink-muted">
                          Low-stock rows
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 rounded-xl border border-danger/25 p-3">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-danger-soft text-danger">
                        <Boxes size={16} />
                      </span>
                      <div>
                        <p className="text-[18px] font-bold text-ink">
                          {num(r.inventory.out_of_stock)}
                        </p>
                        <p className="text-[10px] text-ink-muted">
                          Out-of-stock rows
                        </p>
                      </div>
                    </div>
                  </div>
                  {r.inventory.value_basis === "mixed" && <div className="space-y-2">{(r.source_details || []).map(({source,inventory}) => <div key={source} className="flex justify-between gap-2 border-t border-line pt-2 text-xs"><span>{sourceNames[source] || source} · {inventory?.value_basis === "selling_price" ? "Selling price" : inventory?.value_basis === "cost_price" ? "Cost price" : "Basis unspecified"}</span><b>{inventory?.value == null ? "Not recorded" : money(inventory.value)}</b></div>)}</div>}
                  <p className="text-[10px] text-ink-faint">
                    Inventory valuation uses the basis provided by each
                    connected source. Some sources do not store product cost
                    prices.
                  </p>
                </Card>
                <Card className="flex flex-col gap-4 p-5">
                  <CardHeader
                    title="Purchasing activity"
                    subtitle={
                      r.purchases.available === false
                        ? "Partial coverage: only connected organizations that expose purchase-order records are included; Furniture purchasing represents raw-material procurement."
                        : "Recorded purchase order line totals and receipt progress"
                    }
                  />
                  <div className="flex items-center gap-3 rounded-xl bg-surface p-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
                      <Truck size={19} />
                    </span>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                        {r.purchases.available === false
                          ? "Tracked purchase value · partial"
                          : "Recorded purchase value"}
                      </p>
                      <p className="text-[22px] font-bold tracking-tight text-ink">
                        {money(r.purchases.amount)}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-[10px] text-ink-muted">
                        {r.purchases.quantity_basis === "mixed_units"
                          ? "Quantities ordered"
                          : "Units ordered"}
                      </p>
                      <p className="text-[18px] font-bold text-ink">
                        {r.purchases.available === false
                          ? "Partial"
                          : r.purchases.quantity_basis === "mixed_units"
                            ? "See breakdown"
                            : num(r.purchases.ordered)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-ink-muted">
                        {r.purchases.quantity_basis === "mixed_units"
                          ? "Quantities received"
                          : "Units received"}
                      </p>
                      <p className="text-[18px] font-bold text-ink">
                        {r.purchases.available === false
                          ? "Partial"
                          : r.purchases.quantity_basis === "mixed_units"
                            ? "See breakdown"
                            : num(r.purchases.received)}
                      </p>
                    </div>
                  </div>
                  {r.purchases.available !== false &&
                    r.purchases.quantity_basis !== "mixed_units" && (
                      <MetricBar
                        label="Receiving progress"
                        value={r.purchases.received}
                        max={Number(r.purchases.ordered || 0)}
                        display={`${Number(r.purchases.ordered || 0) > 0 ? Math.min(100, (Number(r.purchases.received || 0) / Number(r.purchases.ordered)) * 100).toFixed(1) : "0.0"}%`}
                        tone="success"
                      />
                    )}
                  {(r.purchases.quantity_basis === "mixed_units" || r.purchases.available === false) && <div className="space-y-2">{(r.source_details || []).map(({source,purchases}) => <div key={source} className="border-t border-line pt-2 text-xs"><b>{sourceNames[source] || source}</b><div className="text-ink-muted">{purchases?.available === false ? "Purchase quantities not recorded" : purchases?.quantity_basis === "mixed_units" ? "Mixed units — see purchase order lines" : "Ordered: "+showQuantity(purchases?.ordered)+" · Received: "+showQuantity(purchases?.received)}</div></div>)}</div>}
                  {r.purchases.quantity_basis === "mixed_units" && (
                    <p className="text-[10px] text-ink-muted">
                      {r.purchases.quantity_note ||
                        "Quantities use different units and are shown per order rather than combined."}
                    </p>
                  )}
                  {r.purchases.quantity_basis !== "mixed_units" &&
                    Number(r.purchases.ordered || 0) >
                      Number(r.purchases.received || 0) && (
                      <p className="text-[10px] text-ink-muted">
                        {num(
                          Number(r.purchases.ordered) -
                            Number(r.purchases.received),
                        )}{" "}
                        units remain unreceived.
                      </p>
                    )}
                </Card>
              </div>
              <Card className="flex flex-col gap-4 p-5">
                <CardHeader
                  title="Sales performance"
                  subtitle={
                    r.sales.profit != null
                      ? r.sales.profit_is_estimate
                        ? "Gross profit is an estimate using current product cost prices"
                        : "Totals from operational sales data"
                      : r.sales.partial
                        ? `Cost and gross profit cover ${r.sales.partial.sources} of ${r.sales.partial.total_sources} organizations (${r.sales.partial.coverage_percent}% of sales revenue). The others do not record product costs.${r.sales.partial.is_estimate ? " Profit is an estimate: Clothing does not store historical costs, so its current product cost prices are used." : ""}`
                        : "Connected organizations do not record product costs, so cost and gross profit are not shown."
                  }
                />
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    ["Sales revenue · selected period", salesTotal == null ? "Unavailable" : money(salesTotal)],
                    [
                      "Cost amount · all time",
                      r.sales.profit != null
                        ? money(r.sales.cost)
                        : r.sales.partial
                          ? money(r.sales.partial.cost)
                          : "Not recorded",
                    ],
                    [
                      "Gross profit · all time",
                      r.sales.profit != null
                        ? money(r.sales.profit)
                        : r.sales.partial
                          ? money(r.sales.partial.profit)
                          : "Not recorded",
                    ],
                    ["Quantity sold · all time", num(r.sales.units)],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-xl bg-surface p-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                        {label}
                      </p>
                      <p className="mt-1 text-[17px] font-bold text-ink">
                        {value}
                      </p>
                    </div>
                  ))}
                </div>
                {r.sales.profit != null && (
                  <div className="grid gap-4 md:grid-cols-2">
                    <MetricBar
                      label="Recorded cost compared with all-time revenue"
                      value={r.sales.cost}
                      max={Math.max(
                        Number(r.sales.amount || 0),
                        Number(r.sales.cost || 0),
                        1,
                      )}
                      display={money(r.sales.cost)}
                      tone="warning"
                    />
                    <MetricBar
                      label="Gross profit compared with all-time revenue"
                      value={Math.max(0, Number(r.sales.profit || 0))}
                      max={Math.max(Number(r.sales.amount || 0), 1)}
                      display={`${Number(r.sales.amount || 0) > 0 ? Math.max(0, (Number(r.sales.profit || 0) / Number(r.sales.amount)) * 100).toFixed(1) : "0.0"}%`}
                      tone="success"
                    />
                  </div>
                )}
              </Card>
            </>
          );
        }}
      </Panel>}
    </>
  );
}
