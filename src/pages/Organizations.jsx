import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Building2, ExternalLink, Package } from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Badge from "../components/ui/Badge";
import DataTable from "../components/ui/DataTable";
import FilterBar from "../components/ui/FilterBar";
import { EmptyState } from "../components/ui/States";
import useQuery from "../hooks/useQuery";
import useDebounce from "../hooks/useDebounce";
import { cleanSearch } from "../lib/db";
import { supabase } from "../lib/supabaseClient";
import { org1Api } from "../lib/org1Api";
import { org2Api } from "../lib/org2Api";
import { org3Api } from "../lib/org3Api";
import { num } from "../lib/format";
import { cachedGet, makeKey, peekCache } from "../lib/apiCache";
import { prefetchOrganization } from "../lib/prefetchOrganization";

const ORG1_ID = "11111111-1111-4111-8111-111111111111";
const DIRECTORY_KEY = makeKey("organizations-page");

function orgMoney(value, currency = "PHP") {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(Number(value || 0));
  } catch {
    return `${currency} ${num(value)}`;
  }
}

// Load the directory first so the page can render without waiting for the
// heavyweight operational overview calculations from all connected organizations.
async function loadDirectory() {
  if (!supabase) throw new Error("Super Admin database is not configured.");
  const centralPromise = supabase
    .from("organizations")
    .select("id,short_code,name,description,is_active")
    .order("name");
  const [central, elDirectory, clDirectory, fuDirectory] = await Promise.all([
    centralPromise,
    org1Api("organizations").then(
      (value) => ({ status: "fulfilled", value }),
      (reason) => ({ status: "rejected", reason }),
    ),
    org2Api("organizations").then(
      (value) => ({ status: "fulfilled", value }),
      (reason) => ({ status: "rejected", reason }),
    ),
    org3Api("organizations").then(
      (value) => ({ status: "fulfilled", value }),
      (reason) => ({ status: "rejected", reason }),
    ),
  ]);
  if (central.error) throw central.error;
  const directoryResults = {
    EL: elDirectory,
    CL: clDirectory,
    FU: fuDirectory,
  };
  const data = (central.data || []).map((row) => {
    const result = directoryResults[row.short_code];
    const record =
      result?.status === "fulfilled" ? result.value?.data?.[0] : null;
    const isElectronics = row.short_code === "EL";
    const isClothing = row.short_code === "CL";
    const isFurniture = row.short_code === "FU";
    return {
      id: isElectronics ? record?.id || ORG1_ID : row.id,
      canonical_id: row.id,
      short_code: row.short_code,
      name: row.name,
      org_name: record?.org_name || row.name,
      description: row.description,
      currency_code:
        record?.currency_code || (isClothing || isFurniture ? "PHP" : "USD"),
      connected: Boolean(record),
      source:
        isElectronics && record
          ? "organization_1"
          : isClothing && record
            ? "organization_2"
            : isFurniture && record
              ? "organization_3"
              : null,
      products_count: null,
      staff_count: null,
      customers_count: null,
      sales_amount: null,
      is_active: row.is_active !== false,
    };
  });
  const warnings = Object.entries(directoryResults)
    .filter(([, result]) => result.status === "rejected")
    .map(
      ([code, result]) =>
        `${code}: ${result.reason?.message || "Not connected"}`,
    );
  return { count: data.length, data, warnings };
}

// This runs after the directory is visible. Slow summaries no longer hold up the
// initial organization table or connection status indicators.
async function loadPerformance() {
  const sources = [
    ["EL", org1Api],
    ["CL", org2Api],
    ["FU", org3Api],
  ];
  const settled = await Promise.all(
    sources.map(async ([code, api]) => {
      try {
        return { status: "fulfilled", code, value: await api("overview") };
      } catch (reason) {
        return { status: "rejected", code, reason };
      }
    }),
  );
  const data = {};
  const warnings = [];
  for (const result of settled) {
    if (result.status === "fulfilled") {
      const overview = result.value || {};
      data[result.code] = {
        products_count: Number(overview.productsCount || 0),
        staff_count: Number(overview.staffCount || 0),
        customers_count: Number(overview.customersCount || 0),
        sales_amount: Number(overview.salesAmount || 0),
      };
    } else
      warnings.push(
        `${result.code}: ${result.reason?.message || "Overview unavailable"}`,
      );
  }
  return { data, warnings };
}

const PERFORMANCE_KEY = makeKey("organizations-performance-page");

function Metric({ icon: Icon, label, value, loading }) {
  return (
    <Card className="flex items-center gap-3 p-4">
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-soft text-brand">
        <Icon size={17} />
      </div>
      <div className="leading-tight">
        <p className="text-[20px] text-ink">{loading ? "—" : num(value)}</p>
        <p className="text-[11px] text-ink-muted">{label}</p>
      </div>
    </Card>
  );
}

export default function Organizations() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const q = useDebounce(cleanSearch(search));
  const directory = useQuery(
    () =>
      cachedGet(DIRECTORY_KEY, loadDirectory, {
        ttl: 60 * 1000,
        persist: true,
        cacheIf: (d) => !d?.warnings?.length,
      }),
    [],
    { peek: () => peekCache(DIRECTORY_KEY) },
  );
  const performance = useQuery(
    () =>
      cachedGet(PERFORMANCE_KEY, loadPerformance, {
        ttl: 60 * 1000,
        persist: true,
        cacheIf: (d) => !d?.warnings?.length,
      }),
    [],
    {
      peek: () => peekCache(PERFORMANCE_KEY),
      enabled: Boolean(directory.data),
    },
  );

  const sourceRows = Array.isArray(directory.data?.data)
    ? directory.data.data
    : [];
  const performanceRows = performance.data?.data || {};
  const isPerformanceLoading = directory.loading || performance.loading;
  const enrichedRows = sourceRows.map((org) => ({
    ...org,
    ...(performanceRows[org.short_code] || {}),
  }));
  const rows = useMemo(
    () =>
      enrichedRows.filter(
        (org) =>
          !q ||
          `${org.name} ${org.org_name} ${org.id} ${org.short_code}`
            .toLowerCase()
            .includes(q.toLowerCase()),
      ),
    [sourceRows, performanceRows, q],
  );
  const connected = enrichedRows.filter((org) => org.connected);
  const productsCount = connected.reduce(
    (sum, org) => sum + org.products_count,
    0,
  );

  const columns = [
    {
      key: "name",
      header: "Organization",
      render: (org) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-wash text-brand">
            <Building2 size={15} />
          </div>
          <div className="leading-tight">
            <p className="text-[12px] font-bold text-ink">{org.name}</p>
            <p className="text-[10px] text-ink-muted">
              {org.short_code} · {org.id}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "currency_code",
      header: "Currency",
      render: (org) => org.currency_code || "—",
    },
    {
      key: "products_count",
      header: "Products",
      render: (org) =>
        org.connected
          ? isPerformanceLoading
            ? "…"
            : num(org.products_count)
          : "—",
    },
    {
      key: "customers_count",
      header: "Customers",
      render: (org) =>
        org.connected
          ? isPerformanceLoading
            ? "…"
            : num(org.customers_count)
          : "—",
    },
    {
      key: "connection",
      header: "Data connection",
      render: (org) => (
        <Badge tone={org.connected ? "success" : "warning"}>
          {org.connected ? "Live connected" : "Not connected"}
        </Badge>
      ),
    },
    {
      key: "actions",
      header: "Details",
      render: (org) => (
        <span
          onMouseEnter={() => org.connected && prefetchOrganization(org)}
          onFocus={() => org.connected && prefetchOrganization(org)}
          onTouchStart={() => org.connected && prefetchOrganization(org)}
        >
          <Button
            icon={ExternalLink}
            disabled={!org.connected}
            onClick={() => navigate(`/organizations/${org.id}`)}
            className="h-8 px-2.5 text-[11px]"
          >
            Open
          </Button>
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        crumb="Dashboard / Organizations"
        title="Organization management"
        description="Company directory with live operational data from connected organization systems."
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-2">
        <Metric
          icon={Building2}
          label="Connected organizations"
          value={connected.length}
          loading={directory.loading}
        />
        <Metric
          icon={Package}
          label="Products across connected organizations"
          value={productsCount}
          loading={isPerformanceLoading}
        />
      </div>

      <section className="space-y-3" aria-labelledby="org-comparison-title">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2
              id="org-comparison-title"
              className="text-[15px] font-bold tracking-tight text-ink"
            >
              Organization performance
            </h2>
            <p className="text-[11px] text-ink-muted">
              Live operational snapshot from each connected organization
            </p>
          </div>
          <span className="hidden text-[10px] text-ink-faint sm:block">
            Revenue is shown in each organization’s source currency
          </span>
        </div>
        {isPerformanceLoading ? (
          <div className="grid gap-3 lg:grid-cols-2">
            {[0, 1].map((i) => (
              <div key={i} className="skeleton h-36 rounded-card" />
            ))}
          </div>
        ) : connected.length ? (
          <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
            {connected.map((org) => {
              const maxSales = Math.max(
                1,
                ...connected.map((item) => Number(item.sales_amount || 0)),
              );
              const pct = Math.max(
                0,
                Math.min(100, (Number(org.sales_amount || 0) / maxSales) * 100),
              );
              return (
                <Card
                  key={org.canonical_id || org.id}
                  className="flex flex-col gap-3 p-4 transition-shadow hover:shadow-lift"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-wash text-brand">
                        <Building2 size={17} />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-bold text-ink">
                          {org.name}
                        </p>
                        <p className="text-[10px] text-ink-muted">
                          {org.short_code} · {org.currency_code || "PHP"}
                        </p>
                      </div>
                    </div>
                    <Badge tone="success">Live connected</Badge>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <p className="text-[18px] font-bold leading-none text-ink tabular-nums">
                        {orgMoney(org.sales_amount, org.currency_code || "PHP")}
                      </p>
                      <p className="mt-1 text-[9px] text-ink-muted">
                        Sales revenue
                      </p>
                    </div>
                    <div>
                      <p className="text-[16px] font-bold leading-none text-ink tabular-nums">
                        {num(org.products_count)}
                      </p>
                      <p className="mt-1 text-[9px] text-ink-muted">Products</p>
                    </div>
                    <div>
                      <p className="text-[16px] font-bold leading-none text-ink tabular-nums">
                        {num(org.customers_count)}
                      </p>
                      <p className="mt-1 text-[9px] text-ink-muted">
                        Customers
                      </p>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-ink-muted">
                        Revenue compared with connected peers
                      </span>
                      <b className="text-ink">{pct.toFixed(0)}%</b>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface">
                      <div
                        className="h-full rounded-full bg-brand transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      icon={ExternalLink}
                      onClick={() => navigate(`/organizations/${org.id}`)}
                      className="h-8 px-2.5 text-[11px]"
                    >
                      Open organization
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <Card className="p-5">
            <p className="text-[12px] text-ink-muted">
              No connected organizations are currently returning operational
              data.
            </p>
          </Card>
        )}
      </section>

      <FilterBar
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search organization name or ID…"
        hasFilters={Boolean(search)}
        onClear={() => setSearch("")}
      />
      <DataTable
        columns={columns}
        rows={rows}
        loading={directory.loading}
        error={directory.error}
        onRetry={directory.reload}
        empty={
          <EmptyState
            icon={Building2}
            title={
              q
                ? "No organization matches your search"
                : "No organizations found"
            }
            message={
              q
                ? "Try another organization name or ID."
                : "Organization records will appear here."
            }
          />
        }
      />
      {!!(
        directory.data?.warnings?.length || performance.data?.warnings?.length
      ) && (
        <p role="status" className="text-[11px] text-warning">
          Some live sources are unavailable:{" "}
          {[
            ...(directory.data?.warnings || []),
            ...(performance.data?.warnings || []),
          ].join(" · ")}
        </p>
      )}
    </>
  );
}
