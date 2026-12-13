import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Download, CreditCard } from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import Button from "../components/ui/Button";
import Card, { CardHeader } from "../components/ui/Card";
import ProgressRow from "../components/ui/ProgressRow";
import Badge from "../components/ui/Badge";
import DataTable from "../components/ui/DataTable";
import Pagination from "../components/ui/Pagination";
import FilterBar from "../components/ui/FilterBar";
import { TxnStatusBadge } from "../components/ui/Badges";
import { EmptyState } from "../components/ui/States";
import { Field, Input, Select } from "../components/ui/Field";
import { useToast } from "../components/ui/Toast";
import useQuery from "../hooks/useQuery";
import useDebounce from "../hooks/useDebounce";
import { cleanSearch } from "../lib/db";
import { companyOrgApi } from "../lib/companyOrgApi";
import { toCsv, downloadCsv } from "../lib/csv";
import {
  formatShortDateTime,
  money,
  num,
  PAYMENT_LABELS,
  paymentText,
} from "../lib/format";

const PAGE = 10;
const iso = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => iso(new Date(Date.now() - n * 86400000));

function Kpi({ label, count, amount, pct, badgeTone, loading }) {
  return (
    <Card className="flex flex-col gap-1.5 p-4">
      <div className="flex items-center justify-between text-[11px] text-ink-muted">
        {label}
        {pct !== undefined && <Badge tone={badgeTone}>{pct}</Badge>}
      </div>
      {loading ? (
        <div className="h-6 w-20 animate-pulse rounded bg-line" />
      ) : (
        <p className="text-[22px] leading-none text-ink">{num(count)}</p>
      )}
      <p className="text-[10px] text-ink-muted">
        {loading ? " " : money(amount, { compact: true })}
      </p>
    </Card>
  );
}

export default function Transactions() {
  const toast = useToast();
  const [params] = useSearchParams();
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(iso(new Date()));
  const [status, setStatus] = useState(params.get("status") || "all");
  const [method, setMethod] = useState("all");
  const [page, setPage] = useState(1);
  const q = useDebounce(cleanSearch(search));
  const validRange =
    /^\d{4}-\d{2}-\d{2}$/.test(from) &&
    /^\d{4}-\d{2}-\d{2}$/.test(to) &&
    from <= to;

  const kpi = useQuery(
    () => (validRange ? companyOrgApi("transaction-kpis", { from, to }) : null),
    [from, to],
  );
  const list = useQuery(
    () =>
      validRange
        ? companyOrgApi("transactions", {
            page,
            limit: PAGE,
            search: q,
            from,
            to,
            status,
            method,
          })
        : { data: [], count: 0 },
    [q, from, to, status, method, page, validRange],
  );

  const change = (setter) => (v) => {
    setter(v);
    setPage(1);
  };
  const hasFilters = Boolean(
    search ||
    status !== "all" ||
    method !== "all" ||
    from !== daysAgo(29) ||
    to !== iso(new Date()),
  );
  const k = kpi.data;
  const pct = (n) =>
    k?.total_count ? `${((n / k.total_count) * 100).toFixed(1)}%` : "0%";
  const statusRows = [
    {
      label: "Completed",
      count: Number(k?.completed_count || 0),
      tone: "success",
    },
    { label: "Pending", count: Number(k?.pending_count || 0), tone: "warning" },
    {
      label: "Refunded / cancelled",
      count: Number(k?.refunded_count || 0),
      tone: "danger",
    },
  ];
  const otherCount = Math.max(
    0,
    Number(k?.total_count || 0) -
      statusRows.reduce((sum, item) => sum + item.count, 0),
  );
  if (otherCount)
    statusRows.push({
      label: "Other statuses",
      count: otherCount,
      tone: "neutral",
    });
  const statusTone = {
    success: "var(--success)",
    warning: "var(--warning)",
    danger: "var(--danger)",
    neutral: "var(--ink-faint)",
  };

  const exportCsv = async () => {
    try {
      const response = await companyOrgApi("transactions", {
        page: 1,
        limit: 5000,
        search: q,
        from,
        to,
        status,
        method,
      });
      const rows = response.data;
      downloadCsv(
        `transactions-${from}-to-${to}.csv`,
        toCsv(rows, [
          { header: "Transaction ID", value: (r) => r.txn_code },
          { header: "Date", value: (r) => r.occurred_at },
          { header: "Customer", value: (r) => r.customer_name },
          { header: "Organization", value: (r) => r.organization_name },
          { header: "Items", value: (r) => r.item_count },
          { header: "First product", value: (r) => r.first_product },
          { header: "Subtotal", value: (r) => r.subtotal },
          { header: "Discount", value: (r) => r.discount },
          { header: "Total", value: (r) => r.total },
          { header: "Payment", value: (r) => paymentText(r) },
          { header: "Status", value: (r) => r.display_status || r.status },
        ]),
      );
      toast.success(
        "Export ready",
        `${rows.length} transactions exported${rows.length === 5000 ? " (first 5,000)" : ""}.`,
      );
    } catch {
      toast.error("Couldn’t export transactions", "Please try again.");
    }
  };

  const columns = [
    { key: "txn_code", header: "Transaction ID" },
    {
      key: "occurred_at",
      header: "Date",
      render: (t) => formatShortDateTime(t.occurred_at),
    },
    {
      key: "customer_name",
      header: "Customer",
      render: (t) => t.customer_name ?? "Walk-in",
    },
    { key: "organization_name", header: "Organization" },
    {
      key: "first_product",
      header: "Product",
      render: (t) =>
        `${t.first_product ?? "—"}${t.item_count > 1 ? ` +${t.item_count - 1} more` : ""}`,
    },
    { key: "total", header: "Amount", render: (t) => money(t.total) },
    { key: "payment", header: "Payment", render: (t) => paymentText(t) },
    {
      key: "status",
      header: "Status",
      render: (t) =>
        t.display_status ? (
          <Badge
            tone={
              t.status === "completed"
                ? "success"
                : t.status === "cancelled"
                  ? "danger"
                  : t.status === "refunded"
                    ? "violet"
                    : "warning"
            }
          >
            {t.display_status}
          </Badge>
        ) : (
          <TxnStatusBadge status={t.status} />
        ),
    },
  ];

  return (
    <>
      <PageHeader
        crumb="Finance / Transactions"
        title="Transaction monitoring"
        description="Monitor sales, products, payment methods, and settlement states across connected organizations."
        actions={
          <Button icon={Download} onClick={exportCsv} disabled={!validRange}>
            Export
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="Transactions in period"
          loading={kpi.loading}
          count={k?.total_count}
          amount={k?.total_amount}
        />
        <Kpi
          label="Completed"
          loading={kpi.loading}
          count={k?.completed_count}
          amount={k?.completed_amount}
          pct={pct(k?.completed_count)}
          badgeTone="success"
        />
        <Kpi
          label="Pending"
          loading={kpi.loading}
          count={k?.pending_count}
          amount={k?.pending_amount}
          pct={pct(k?.pending_count)}
          badgeTone="warning"
        />
        <Kpi
          label="Refunded / cancelled"
          loading={kpi.loading}
          count={k?.refunded_count}
          amount={k?.refunded_amount}
          pct={pct(k?.refunded_count)}
          badgeTone="danger"
        />
      </div>

      <Card className="flex flex-col gap-3 p-4">
        <CardHeader
          title="Transaction status distribution"
          subtitle={`Status mix for ${from} through ${to}`}
        />
        {kpi.loading ? (
          <div className="skeleton h-24 rounded-lg" />
        ) : kpi.error ? (
          <p
            role="alert"
            className="rounded-lg bg-danger-soft px-3 py-4 text-center text-[11px] text-danger"
          >
            Transaction status summary is unavailable. Check the KPI error above
            and retry.
          </p>
        ) : statusRows.length && Number(k?.total_count || 0) > 0 ? (
          <div className="space-y-3">
            <div
              className="flex h-3 overflow-hidden rounded-full bg-surface"
              role="img"
              aria-label={statusRows
                .map((item) => `${item.label}: ${item.count}`)
                .join(", ")}
            >
              {statusRows
                .filter((item) => item.count > 0)
                .map((item) => (
                  <span
                    key={item.label}
                    style={{
                      width: `${(item.count / Number(k.total_count)) * 100}%`,
                      background: statusTone[item.tone],
                    }}
                  />
                ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {statusRows.map((item) => (
                <ProgressRow
                  key={item.label}
                  label={item.label}
                  value={`${num(item.count)} · ${pct(item.count)}`}
                  pct={
                    Number(k?.total_count || 0)
                      ? (item.count / Number(k.total_count)) * 100
                      : 0
                  }
                  color={statusTone[item.tone]}
                />
              ))}
            </div>
          </div>
        ) : (
          <p className="rounded-lg bg-surface px-3 py-4 text-center text-[11px] text-ink-muted">
            No transactions were recorded in this date range.
          </p>
        )}
      </Card>

      <div className="flex flex-wrap items-end gap-3">
        <div className="w-40">
          <Field label="From" htmlFor="t-from">
            <Input
              id="t-from"
              type="date"
              value={from}
              max={to}
              onChange={(e) => change(setFrom)(e.target.value)}
            />
          </Field>
        </div>
        <div className="w-40">
          <Field label="To" htmlFor="t-to">
            <Input
              id="t-to"
              type="date"
              value={to}
              min={from}
              max={iso(new Date())}
              onChange={(e) => change(setTo)(e.target.value)}
            />
          </Field>
        </div>
        {!validRange && (
          <p role="alert" className="pb-2.5 text-[11px] text-danger">
            Choose a valid date range (From must not be after To).
          </p>
        )}
      </div>

      <FilterBar
        search={search}
        onSearch={change(setSearch)}
        searchPlaceholder="Search by ID, customer or product…"
        hasFilters={hasFilters}
        onClear={() => {
          setSearch("");
          setStatus("all");
          setMethod("all");
          setFrom(daysAgo(29));
          setTo(iso(new Date()));
          setPage(1);
        }}
        selects={[
          {
            label: "Status",
            value: status,
            onChange: change(setStatus),
            options: [
              ["all", "All statuses"],
              ["completed", "Completed"],
              ["pending", "Pending"],
              ["refunded", "Refunded"],
              ["cancelled", "Cancelled"],
            ],
          },
        ]}
        extra={
          <div className="w-52">
            <Field label="Payment method" htmlFor="t-method">
              <Select
                id="t-method"
                value={method}
                onChange={(e) => change(setMethod)(e.target.value)}
              >
                <option value="all">All methods</option>
                {Object.entries(PAYMENT_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        }
      />

      <DataTable
        columns={columns}
        rows={list.data?.data}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        empty={
          <EmptyState
            icon={CreditCard}
            title={
              hasFilters
                ? "No transactions match your filters"
                : "No transactions in this period"
            }
            message="Try a wider date range or adjust your filters."
          />
        }
        footer={
          <Pagination
            page={page}
            pageSize={PAGE}
            total={list.data?.count ?? 0}
            onPage={setPage}
          />
        }
      />
    </>
  );
}
