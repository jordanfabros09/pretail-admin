import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Building2,
  Package,
  Users,
  ContactRound,
  CreditCard,
  Boxes,
  BadgeDollarSign,
  Download,
  TriangleAlert,
  ArrowRight,
  CheckCircle2,
  Clock3,
  RotateCcw,
  XCircle,
} from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import Card, { CardHeader } from "../components/ui/Card";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import StatCard from "../components/ui/StatCard";
import ProgressRow from "../components/ui/ProgressRow";
import { Select } from "../components/ui/Field";
import { ErrorState, Spinner } from "../components/ui/States";
import DateRangePicker from "../components/DateRangePicker";
import SalesTrend from "../components/charts/SalesTrend";
import StockHealth from "../components/charts/StockHealth";
import RankedBars from "../components/charts/RankedBars";
import OrgDonut from "../components/charts/OrgDonut";
import HourlyBars from "../components/charts/HourlyBars";
import { useToast } from "../components/ui/Toast";
import { useAuth } from "../context/AuthContext";
import useQuery from "../hooks/useQuery";
import { supabase } from "../lib/supabaseClient";
import { companyOrgApi } from "../lib/companyOrgApi";
import {
  isValidRange,
  presetRange,
  formatRange,
  rangeLabel,
  previousRange,
  localISO,
} from "../lib/dates";
import { bucketHours, greeting, withShares } from "../lib/dashboardData";
import {
  isNegativeChange,
  money,
  moneyCompact,
  num,
  pctChange,
  timeAgo,
} from "../lib/format";
import { ORG_COLORS } from "../lib/theme";
import { toCsv, downloadCsv } from "../lib/csv";
import {
  buildMonthlySalesRows,
  firstDayOfMonthOffset,
} from "../lib/monthlySales";

function rowsFrom(response) {
  return Array.isArray(response?.data) ? response.data : [];
}

function monthLabel(date, includeYear = false) {
  return new Intl.DateTimeFormat(
    "en-US",
    includeYear ? { month: "short", year: "2-digit" } : { month: "short" },
  ).format(date);
}

function Panel({
  loading,
  error,
  onRetry,
  children,
  className = "",
  skeleton = 120,
}) {
  if (loading)
    return (
      <div className={className} role="status" aria-label="Loading">
        <div
          className="skeleton w-full rounded-lg"
          style={{ height: skeleton }}
        />
      </div>
    );
  if (error)
    return (
      <div className={className}>
        <ErrorState message={error} onRetry={onRetry} />
      </div>
    );
  return children;
}

const TRANSACTION_STATES = [
  {
    key: "completed",
    label: "Completed",
    className: "bg-success",
    pillClass: "bg-success-soft text-success",
    Icon: CheckCircle2,
  },
  {
    key: "pending",
    label: "Pending",
    className: "bg-warning",
    pillClass: "bg-warning-soft text-warning",
    Icon: Clock3,
  },
  {
    key: "cancelled",
    label: "Cancelled",
    className: "bg-danger",
    pillClass: "bg-danger-soft text-danger",
    Icon: XCircle,
  },
  {
    key: "refunded",
    label: "Refunded",
    className: "bg-violet",
    pillClass: "bg-violet-soft text-violet",
    Icon: RotateCcw,
  },
];

function TransactionStatusCard({ rows, loading, error, onRetry, rangeLabel }) {
  const counts = TRANSACTION_STATES.map((state) => ({
    ...state,
    count: rows.filter(
      (row) =>
        String(row.status || "")
          .trim()
          .toLowerCase() === state.key,
    ).length,
  }));
  const total = counts.reduce((sum, item) => sum + item.count, 0);
  return (
    <Card className="flex min-w-0 flex-col gap-4 p-5">
      <CardHeader
        title="Transaction outcome"
        subtitle={`Recorded order status · ${rangeLabel}`}
      />
      <Panel loading={loading} error={error} onRetry={onRetry} skeleton={140}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[27px] font-bold leading-none tracking-tight text-ink tabular-nums">
              {num(total)}
            </p>
            <p className="mt-1 text-[10px] text-ink-muted">
              Transactions in range
            </p>
          </div>
          <Badge tone={total ? "info" : "neutral"}>
            {total
              ? `${counts[0].count ? Math.round((counts[0].count / total) * 100) : 0}% completed`
              : "No activity"}
          </Badge>
        </div>
        <div
          className="flex h-2.5 overflow-hidden rounded-full bg-surface"
          aria-label="Transaction status distribution"
        >
          {counts.map(
            (item) =>
              item.count > 0 && (
                <span
                  key={item.key}
                  className={`${item.className} h-full first:rounded-l-full last:rounded-r-full`}
                  style={{
                    width: `${(item.count / Math.max(total, 1)) * 100}%`,
                  }}
                  title={`${item.label}: ${item.count}`}
                />
              ),
          )}
        </div>
        <ul className="grid grid-cols-2 gap-x-3 gap-y-3">
          {counts.map((item) => (
            <li key={item.key} className="flex min-w-0 items-center gap-2">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${item.pillClass}`}
              >
                <item.Icon size={14} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[10px] text-ink-muted">
                  {item.label}
                </span>
                <b className="block text-[15px] leading-tight text-ink tabular-nums">
                  {num(item.count)}
                </b>
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </Card>
  );
}

export default function Dashboard() {
  const toast = useToast();
  const { profile } = useAuth();
  // Named presets (Today, This month, All time …) are re-resolved against today's date on every render,
  // so a dashboard left open past midnight rolls forward instead of staying on yesterday.
  const [selection, setRange] = useState(() => ({
    ...presetRange("month"),
    preset: "month",
  }));
  const [monthlyMonths, setMonthlyMonths] = useState(60);
  const [org, setOrg] = useState("all");
  const today = localISO();
  const range =
    selection.preset && selection.preset !== "custom"
      ? { ...presetRange(selection.preset), preset: selection.preset }
      : selection;
  const isAllTime = range.preset === "all";
  const ok = isValidRange(range);
  const monthlyFrom = firstDayOfMonthOffset(monthlyMonths - 1);
  const prior = previousRange(range);
  const organizationOptionsQuery = useQuery(
    () => companyOrgApi("organizations"),
    [],
    { peek: () => companyOrgApi.peek("organizations") },
  );
  const organizationOptions = useMemo(
    () => organizationOptionsQuery.data?.data || [],
    [organizationOptionsQuery.data],
  );
  const connectedScope =
    org === "all" || organizationOptions.some((item) => item.id === org);
  const scopeName =
    org === "all"
      ? "All connected organizations"
      : organizationOptions.find((item) => item.id === org)?.name ||
        "Selected organization";

  const overview = useQuery(
    () => companyOrgApi("overview", { organizationId: org }),
    [org],
    { peek: () => companyOrgApi.peek("overview", { organizationId: org }) },
  );
  const period = useQuery(
    () =>
      ok
        ? companyOrgApi("transaction-kpis", {
            organizationId: org,
            from: range.from,
            to: range.to,
          })
        : null,
    [org, range.from, range.to, ok],
    {
      peek: () =>
        ok
          ? companyOrgApi.peek("transaction-kpis", {
              organizationId: org,
              from: range.from,
              to: range.to,
            })
          : undefined,
    },
  );
  const compare = ok && !isAllTime;
  const previousPeriod = useQuery(
    () =>
      compare
        ? companyOrgApi("transaction-kpis", {
            organizationId: org,
            from: prior.from,
            to: prior.to,
          })
        : null,
    [org, prior.from, prior.to, compare],
    {
      peek: () =>
        compare
          ? companyOrgApi.peek("transaction-kpis", {
              organizationId: org,
              from: prior.from,
              to: prior.to,
            })
          : undefined,
    },
  );
  const monthlyTransactions = useQuery(
    () =>
      companyOrgApi("dashboard-transactions", {
        organizationId: org,
        from: monthlyFrom,
        to: today,
      }),
    [org, monthlyFrom, today],
    {
      peek: () =>
        companyOrgApi.peek("dashboard-transactions", {
          organizationId: org,
          from: monthlyFrom,
          to: today,
        }),
    },
  );
  const todayTransactions = useQuery(
    () =>
      companyOrgApi("dashboard-transactions", {
        organizationId: org,
        from: today,
        to: today,
      }),
    [org, today],
    {
      peek: () =>
        companyOrgApi.peek("dashboard-transactions", {
          organizationId: org,
          from: today,
          to: today,
        }),
    },
  );
  const recentTransactions = useQuery(
    () =>
      companyOrgApi("dashboard-transactions", {
        organizationId: org,
        limit: 5,
      }),
    [org],
    {
      peek: () =>
        companyOrgApi.peek("dashboard-transactions", {
          organizationId: org,
          limit: 5,
        }),
    },
  );
  const performance = useQuery(
    () =>
      companyOrgApi("organization-performance", {
        organizationId: org,
        from: range.from,
        to: range.to,
      }),
    [org, range.from, range.to],
    {
      peek: () =>
        companyOrgApi.peek("organization-performance", {
          organizationId: org,
          from: range.from,
          to: range.to,
        }),
    },
  );

  const first = (profile?.full_name || "").split(" ")[0];
  const orgData = connectedScope ? overview.data : null;
  const periodData = connectedScope ? period.data : null;
  const previousData = connectedScope && compare ? previousPeriod.data : null;
  const units = Number(orgData?.inventoryUnits ?? 0);
  const lowStock = Number(orgData?.lowStock ?? 0);
  const outOfStock = Number(orgData?.outOfStock ?? 0);
  const alerts = lowStock + outOfStock;
  const salesChange =
    periodData && previousData
      ? pctChange(periodData.completed_amount, previousData.completed_amount)
      : null;
  const txnChange =
    periodData && previousData
      ? pctChange(periodData.total_count, previousData.total_count)
      : null;

  const monthlyRows = useMemo(
    () =>
      buildMonthlySalesRows(rowsFrom(monthlyTransactions.data), monthlyMonths),
    [monthlyTransactions.data, monthlyMonths],
  );

  const currentMonth = monthlyRows.at(-1);
  const previousMonth = monthlyRows.at(-2);
  const monthDiff =
    currentMonth && previousMonth
      ? Number(currentMonth.net_sales) - Number(previousMonth.net_sales)
      : null;
  const monthlyAverage = monthlyRows.length
    ? monthlyRows.reduce((sum, row) => sum + Number(row.net_sales), 0) /
      monthlyRows.length
    : 0;
  const bestRow = monthlyRows.reduce(
    (best, row) =>
      Number(row.net_sales) > Number(best?.net_sales ?? 0) ? row : best,
    null,
  );
  const bestMonth = bestRow
    ? {
        name: monthLabel(
          new Date(`${bestRow.month}T00:00:00`),
          monthlyMonths > 12,
        ),
        value: Number(bestRow.net_sales),
      }
    : null;
  const previousMonthName = previousMonth
    ? monthLabel(
        new Date(`${previousMonth.month}T00:00:00`),
        monthlyMonths > 12,
      )
    : "";
  const currentMonthName = currentMonth
    ? new Intl.DateTimeFormat("en-US", { month: "long" }).format(
        new Date(`${currentMonth.month}T00:00:00`),
      )
    : "";
  const salesByOrganization = useMemo(
    () =>
      (performance.data || []).map((row) => ({
        organization_id: row.organization_id,
        organization_name: row.organization_name,
        net_sales: Number(row.net_sales || 0),
        txn_count: Number(row.txn_count || 0),
        product_count: Number(row.product_count || 0),
        inventory_units: Number(row.inventory_units || 0),
      })),
    [performance.data],
  );
  const sharesRows = withShares(salesByOrganization);
  const hourlyRows = useMemo(() => {
    const counts = new Array(24).fill(0);
    for (const transaction of rowsFrom(todayTransactions.data)) {
      const date = new Date(transaction.transaction_date);
      if (!Number.isNaN(date.getTime())) counts[date.getHours()] += 1;
    }
    return counts.map((count, hour) => ({ hour, txn_count: count }));
  }, [todayTransactions.data]);
  const recentRows = rowsFrom(recentTransactions.data);
  const historyRows = rowsFrom(monthlyTransactions.data);
  const topProducts = Array.isArray(orgData?.topProducts)
    ? orgData.topProducts
    : [];
  const historyLabel =
    monthlyMonths === 12
      ? "last 12 months"
      : monthlyMonths === 36
        ? "last 3 years"
        : "last 5 years";

  const exportSummary = () => {
    if (!ok || !orgData || !periodData)
      return toast.error(
        "Nothing to export yet",
        "Wait for the dashboard to finish loading.",
      );
    const kv = [
      ["Scope", scopeName],
      ["Period", isAllTime ? "All time" : formatRange(range)],
      ["Connected organizations", organizationOptions.length],
      ["Products", orgData.productsCount],
      ["Staff", orgData.staffCount],
      ["Customers", orgData.customersCount],
      ["Transactions", periodData.total_count],
      ["Completed transactions", periodData.completed_count],
      ["Net sales", periodData.completed_amount],
      ["Inventory units", orgData.inventoryUnits],
      ["Low-stock products", orgData.lowStock],
      ["Out-of-stock products", orgData.outOfStock],
    ];
    const parts = [
      toCsv(kv, [
        { header: "Metric", value: (row) => row[0] },
        { header: "Value", value: (row) => row[1] },
      ]),
    ];
    if (topProducts.length)
      parts.push(
        toCsv(topProducts, [
          { header: "Top product", value: (row) => row.product_name },
          {
            header: "Organization",
            value: (row) => row.organization_name || "",
          },
          { header: "Units sold", value: (row) => row.units },
          { header: "Revenue", value: (row) => row.revenue },
        ]),
      );
    downloadCsv(
      isAllTime
        ? `dashboard-summary-all-time-${today}.csv`
        : `dashboard-summary-${range.from}-to-${range.to}.csv`,
      parts.join("\r\n\r\n"),
    );
    void supabase
      ?.rpc("log_activity", {
        p_action: "Exported dashboard summary",
        p_module: "Reports",
      })
      .then(({ error }) => {
        if (error)
          console.warn(
            "Dashboard export activity was not logged:",
            error.message,
          );
      });
    toast.success("Summary exported", "Opens in Excel or any spreadsheet app.");
  };

  const queryError =
    overview.error || period.error || organizationOptionsQuery.error;
  const retryAll = () => {
    overview.reload();
    period.reload();
    previousPeriod.reload();
    monthlyTransactions.reload();
    todayTransactions.reload();
    recentTransactions.reload();
    performance.reload();
    organizationOptionsQuery.reload();
  };

  return (
    <>
      <PageHeader
        crumb="Dashboard / Overview"
        title={`${greeting()}${first ? `, ${first}` : ""}`}
        description={`${scopeName} · live operational data as of ${new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`}
        actions={
          <>
            <div className="w-56">
              <Select
                aria-label="Organization"
                value={org}
                onChange={(e) => setOrg(e.target.value)}
              >
                <option value="all">All connected organizations</option>
                {organizationOptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </div>
            <DateRangePicker value={range} onChange={setRange} />
            <Button
              variant="primary"
              icon={Download}
              onClick={exportSummary}
              disabled={!ok || !orgData || !periodData}
            >
              Export summary
            </Button>
          </>
        }
      />

      {!ok && (
        <p role="alert" className="text-[12px] text-danger">
          Choose a valid date range to see the numbers.
        </p>
      )}
      {queryError && <ErrorState message={queryError} onRetry={retryAll} />}
      {!!organizationOptionsQuery.data?.warnings?.length && (
        <p role="status" className="text-[11px] text-warning">
          Some organization data sources are unavailable:{" "}
          {organizationOptionsQuery.data.warnings.join(" · ")}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          icon={Building2}
          label="Connected organizations"
          loading={organizationOptionsQuery.loading}
          value={num(organizationOptions.length)}
          badge="Live sources"
        />
        <StatCard
          icon={Package}
          tone="violet"
          label="Products"
          loading={overview.loading}
          value={num(orgData?.productsCount)}
        />
        <StatCard
          icon={Users}
          tone="green"
          label="Staff"
          loading={overview.loading}
          value={num(orgData?.staffCount)}
        />
        <StatCard
          icon={ContactRound}
          label="Customers"
          loading={overview.loading}
          value={num(orgData?.customersCount)}
        />
        <StatCard
          icon={CreditCard}
          tone="green"
          label="Transactions"
          loading={period.loading}
          value={num(periodData?.total_count)}
          badge={txnChange ?? undefined}
          badgeTone={isNegativeChange(txnChange) ? "danger" : "success"}
        />
        <StatCard
          icon={Boxes}
          tone="amber"
          label="Inventory units"
          loading={overview.loading}
          value={num(units)}
          badge={
            orgData && units
              ? `${((Number(orgData.healthyUnits || 0) / units) * 100).toFixed(1)}% healthy`
              : undefined
          }
        />
        <StatCard
          icon={BadgeDollarSign}
          label="Net sales"
          loading={period.loading}
          value={moneyCompact(periodData?.completed_amount)}
          badge={salesChange ?? undefined}
          badgeTone={isNegativeChange(salesChange) ? "danger" : "success"}
        />
        <Link
          to="/inventory"
          className="block rounded-card focus-visible:outline-brand"
        >
          <Card className="flex h-full flex-col gap-2.5 p-4 transition-colors hover:bg-surface">
            <div className="flex items-start justify-between">
              <span className="text-[11px] text-ink-muted">Stock alerts</span>
              {orgData && (
                <Badge tone={alerts ? "warning" : "success"}>
                  {alerts ? "Needs attention" : "All healthy"}
                </Badge>
              )}
            </div>
            {overview.loading ? (
              <div className="h-[26px] w-16 animate-pulse rounded bg-line" />
            ) : (
              <p className="text-[22px] leading-none text-ink">{num(alerts)}</p>
            )}
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <TriangleAlert size={12} /> {num(lowStock)} low ·{" "}
              {num(outOfStock)} out of stock
            </p>
          </Card>
        </Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card className="flex flex-col gap-3 p-5">
          <CardHeader
            title="Monthly sales"
            subtitle={`Completed sales · last ${monthlyMonths === 12 ? "12 months" : monthlyMonths === 36 ? "3 years" : "5 years"}`}
            action={
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {[12, 36, 60].map((months) => (
                  <button
                    key={months}
                    type="button"
                    onClick={() => setMonthlyMonths(months)}
                    aria-pressed={monthlyMonths === months}
                    className={`rounded-md border px-2.5 py-1 text-[10px] font-semibold transition-colors ${monthlyMonths === months ? "border-brand bg-brand-soft text-brand" : "border-line text-ink-muted hover:bg-surface"}`}
                  >
                    {months === 12 ? "1Y" : months === 36 ? "3Y" : "5Y"}
                  </button>
                ))}
                {monthDiff !== null && (
                  <Badge tone={monthDiff >= 0 ? "success" : "danger"}>
                    {monthDiff >= 0 ? "▲ +" : "▼ −"}
                    {moneyCompact(Math.abs(monthDiff))} vs {previousMonthName}
                  </Badge>
                )}
              </div>
            }
          />
          <Panel
            loading={monthlyTransactions.loading}
            error={monthlyTransactions.error}
            onRetry={monthlyTransactions.reload}
            skeleton={230}
          >
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[28px] font-bold leading-tight tracking-tight text-ink">
                  {money(currentMonth?.net_sales ?? 0)}
                </p>
                <p className="text-[11px] text-ink-muted">
                  {currentMonthName || "Current month"} total
                </p>
              </div>
              <dl className="flex gap-5 text-[11px]">
                <div>
                  <dt className="text-ink-muted">Monthly average</dt>
                  <dd className="font-bold text-ink">
                    {moneyCompact(monthlyAverage)}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-muted">Best month</dt>
                  <dd className="font-bold text-ink">
                    {bestMonth
                      ? `${bestMonth.name} · ${moneyCompact(bestMonth.value)}`
                      : "—"}
                  </dd>
                </div>
              </dl>
            </div>
            <SalesTrend data={monthlyRows} height={200} />
          </Panel>
        </Card>
        <Card className="flex flex-col gap-3 p-5">
          <CardHeader
            title="Sales by organization"
            subtitle={`Share of completed sales · ${rangeLabel(range)}`}
          />
          <Panel
            loading={performance.loading}
            error={performance.error}
            onRetry={performance.reload}
            skeleton={170}
          >
            {sharesRows.length === 0 ||
            sharesRows.every((row) => Number(row.net_sales) === 0) ? (
              <p className="py-8 text-center text-[12px] text-ink-muted">
                No completed sales in this period.
              </p>
            ) : (
              <div className="flex flex-col items-center gap-4 sm:flex-row lg:flex-col xl:flex-row">
                <OrgDonut
                  data={sharesRows}
                  centerLabel={moneyCompact(
                    sharesRows.reduce(
                      (sum, row) => sum + Number(row.net_sales),
                      0,
                    ),
                  )}
                />
                <ul className="w-full flex-1 space-y-2.5 text-[11px]">
                  {sharesRows.map((row, index) => (
                    <li
                      key={row.organization_id}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="flex min-w-0 items-center gap-2 text-ink-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{
                            background: ORG_COLORS[index % ORG_COLORS.length],
                          }}
                        />
                        <span className="truncate">
                          {row.organization_name}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <b className="block text-ink">
                          {Math.round(row.share)}%
                        </b>
                        <span className="text-[10px] text-ink-muted">
                          {moneyCompact(row.net_sales)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Panel>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-4">
        <Card className="flex min-w-0 flex-col gap-4 p-5">
          <CardHeader
            title="Inventory status"
            subtitle={`${num(units)} units monitored`}
          />
          <Panel
            loading={overview.loading}
            error={overview.error}
            onRetry={overview.reload}
            skeleton={130}
          >
            <StockHealth
              healthy={orgData?.healthyUnits}
              low={orgData?.lowStockUnits}
              out={outOfStock}
            />
          </Panel>
        </Card>
        <TransactionStatusCard
          rows={historyRows}
          loading={monthlyTransactions.loading}
          error={monthlyTransactions.error}
          onRetry={monthlyTransactions.reload}
          rangeLabel={historyLabel}
        />
        <Card className="flex min-w-0 flex-col gap-3 p-5">
          <Panel
            loading={todayTransactions.loading}
            error={todayTransactions.error}
            onRetry={todayTransactions.reload}
            skeleton={190}
          >
            <CardHeader
              title="Transaction activity"
              subtitle={`Today · ${num(rowsFrom(todayTransactions.data).length)} transactions`}
            />
            <HourlyBars data={bucketHours(hourlyRows, new Date().getHours())} />
          </Panel>
        </Card>
        <Card className="flex min-w-0 flex-col gap-3 p-5">
          <CardHeader
            title="Top-selling products"
            subtitle="Ranked by recorded lifetime revenue"
          />
          <Panel
            loading={overview.loading}
            error={overview.error}
            onRetry={overview.reload}
            skeleton={160}
          >
            {topProducts.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-ink-muted">
                No completed product sales found.
              </p>
            ) : (
              <RankedBars
                items={topProducts
                  .slice(0, 5)
                  .map((product) => ({
                    key: `${product.organization_id || ""}-${product.product_key || product.product_name}`,
                    label: product.product_name,
                    sub: product.organization_name,
                    value: product.revenue,
                  }))}
              />
            )}
          </Panel>
        </Card>
      </div>

      <section aria-labelledby="orgperf">
        <h2 id="orgperf" className="text-[15px] font-bold text-ink">
          Organization performance
        </h2>
        <p className="mb-3 text-[11px] text-ink-muted">
          Performance from connected operational data sources
        </p>
        <Panel
          loading={performance.loading}
          error={performance.error}
          onRetry={performance.reload}
        >
          {sharesRows.length === 0 ? (
            <p className="py-5 text-center text-[12px] text-ink-muted">
              No connected organization data for this selection.
            </p>
          ) : (
            <div className="grid gap-4 lg:grid-cols-3">
              {sharesRows.map((row, index) => (
                <Link
                  key={row.organization_id}
                  to={`/organizations/${row.organization_id}`}
                  className="block rounded-card focus-visible:outline-brand"
                >
                  <Card className="flex h-full flex-col gap-3 p-4 transition-colors hover:bg-surface">
                    <div className="flex items-center justify-between">
                      <h3 className="text-[14px] font-bold text-ink">
                        {row.organization_name}
                      </h3>
                      <Badge tone="success">Connected</Badge>
                    </div>
                    <dl className="grid grid-cols-4 gap-2 text-[10px] text-ink-muted">
                      {[
                        ["Products", num(row.product_count)],
                        ["Sales", moneyCompact(row.net_sales)],
                        ["Inventory", num(row.inventory_units)],
                        ["Txns", num(row.txn_count)],
                      ].map(([key, value]) => (
                        <div key={key}>
                          <dd className="text-[13px] font-bold text-ink">
                            {value}
                          </dd>
                          <dt>{key}</dt>
                        </div>
                      ))}
                    </dl>
                    <ProgressRow
                      label="Share of connected sales"
                      value={`${Math.round(row.share)}%`}
                      pct={row.share}
                      color={ORG_COLORS[index % ORG_COLORS.length]}
                    />
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </Panel>
      </section>

      <Card className="p-5">
        <CardHeader
          title="Recent activity"
          subtitle={`Latest sales transactions · ${scopeName}`}
          action={
            <Link
              to="/transactions"
              className="flex items-center gap-1 text-[11px] text-brand hover:underline"
            >
              Open transactions <ArrowRight size={12} />
            </Link>
          }
        />
        <Panel
          loading={recentTransactions.loading}
          error={recentTransactions.error}
          onRetry={recentTransactions.reload}
        >
          {recentRows.length === 0 ? (
            <p className="py-6 text-center text-[12px] text-ink-muted">
              No transactions recorded yet.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-line">
              {recentRows.map((row) => (
                <li
                  key={`${row.organization_id || ""}-${row.id}`}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[12px] text-ink">
                      {row.transaction_no ||
                        row.txn_code ||
                        "Sales transaction"}
                    </p>
                    <p className="text-[10px] text-ink-muted">
                      {row.organization_name} ·{" "}
                      {money(row.total_amount ?? row.total)} ·{" "}
                      {row.status || "—"}
                    </p>
                  </div>
                  <Badge tone="info" className="shrink-0">
                    {timeAgo(row.transaction_date || row.occurred_at)}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </Card>
    </>
  );
}
