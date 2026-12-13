import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Eye, Package } from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import DataTable from "../components/ui/DataTable";
import Card, { CardHeader } from "../components/ui/Card";
import Pagination from "../components/ui/Pagination";
import FilterBar from "../components/ui/FilterBar";
import { ActiveBadge, StockBadge } from "../components/ui/Badges";
import { Field, Select } from "../components/ui/Field";
import { EmptyState } from "../components/ui/States";
import ProductDetailModal from "../components/ProductDetailModal";
import useQuery from "../hooks/useQuery";
import useDebounce from "../hooks/useDebounce";
import { cleanSearch } from "../lib/db";
import { companyOrgApi } from "../lib/companyOrgApi";
import { formatDate, money, num } from "../lib/format";

const PAGE = 10;
const STOCK_FILTERS = ["in_stock", "low_stock", "out_of_stock"];

const SUMMARY_TILES = [
  { key: "all", label: "All products", field: "total", dot: "#6b7280" },
  { key: "in_stock", label: "In stock", field: "in_stock", dot: "#18845b" },
  { key: "low_stock", label: "Low stock", field: "low_stock", dot: "#b76a13" },
  {
    key: "out_of_stock",
    label: "Out of stock",
    field: "out_of_stock",
    dot: "#c53d4d",
  },
];

export default function Products() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [org, setOrg] = useState("all");
  // A link such as /products?stock=low_stock opens the page already filtered.
  const [searchParams] = useSearchParams();
  const initialStock = searchParams.get("stock");
  const [stock, setStock] = useState(
    STOCK_FILTERS.includes(initialStock) ? initialStock : "all",
  );
  const [lifecycle, setLifecycle] = useState("active");
  const [page, setPage] = useState(1);
  const [viewProduct, setViewProduct] = useState(null);
  const q = useDebounce(cleanSearch(search));

  const orgs = useQuery(() => companyOrgApi("organizations"), []);
  const cats = useQuery(async () => companyOrgApi("categories"), []);
  const categoryNames = [
    ...new Set(
      (Array.isArray(cats.data) ? cats.data : [])
        .map((c) => c.category_name)
        .filter(Boolean),
    ),
  ];

  const list = useQuery(
    () =>
      companyOrgApi("products", {
        organizationId: org,
        page,
        limit: PAGE,
        search: q,
        category: category === "all" ? "" : category,
        stock: stock === "all" ? "" : stock,
        lifecycle,
      }),
    [q, category, stock, lifecycle, page, org],
  );

  const productSummary = list.data?.summary || {};
  const stockMix = [
    {
      label: "In stock",
      value: Number(productSummary.in_stock || 0),
      className: "bg-success",
    },
    {
      label: "Low stock",
      value: Number(productSummary.low_stock || 0),
      className: "bg-warning",
    },
    {
      label: "Out of stock",
      value: Number(productSummary.out_of_stock || 0),
      className: "bg-danger",
    },
  ];
  const stockMixTotal = stockMix.reduce((sum, item) => sum + item.value, 0);

  const reset = () => {
    setSearch("");
    setCategory("all");
    setOrg("all");
    setStock("all");
    setLifecycle("active");
    setPage(1);
  };
  const hasFilters = Boolean(
    search ||
    category !== "all" ||
    org !== "all" ||
    stock !== "all" ||
    lifecycle !== "active",
  );
  const change = (setter) => (v) => {
    setter(v);
    setPage(1);
  };

  const columns = [
    { key: "product_code", header: "Product ID" },
    {
      key: "name",
      header: "Product name",
      render: (p) => (
        <div className="leading-tight">
          <p className="text-[12px] font-bold text-ink">{p.name}</p>
          <p className="text-[10px] text-ink-muted">{p.sku ? `SKU ${p.sku}` : p.slug ? `Slug ${p.slug}` : `ID ${String(p.id || "").slice(0, 8)}`}</p>
        </div>
      ),
    },
    {
      key: "org",
      header: "Organization / category",
      render: (p) =>
        `${p.organization_name}${p.category_name ? ` · ${p.category_name}` : ""}`,
    },
    { key: "price", header: "Price", render: (p) => money(p.price) },
    {
      key: "stock_quantity",
      header: "Stock",
      render: (p) => (
        <div className="flex items-center gap-2">
          <span>{num(p.stock_quantity)}</span>
          {p.is_active && <StockBadge status={p.stock_status} />}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (p) => <ActiveBadge active={p.is_active} />,
    },
    {
      key: "created_at",
      header: "Date added",
      render: (p) => formatDate(p.created_at),
    },
    {
      key: "actions",
      header: "Details",
      render: (p) => (
        <button
          aria-label={`View ${p.name}`}
          onClick={() => setViewProduct(p)}
          className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink"
        >
          <Eye size={15} />
        </button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        crumb="Catalog / Products"
        title="Product management"
        description="View product catalogs, pricing, availability, and lifecycle status across connected organizations."
      />

      <div
        className="grid grid-cols-2 gap-2 lg:grid-cols-4"
        role="group"
        aria-label="Filter products by stock status"
      >
        {SUMMARY_TILES.map((tile) => {
          const selected =
            stock === tile.key || (tile.key === "all" && stock === "all");
          const count = list.data?.summary?.[tile.field];
          return (
            <button
              key={tile.key}
              type="button"
              aria-pressed={selected}
              onClick={() => change(setStock)(tile.key)}
              className={`flex flex-col gap-1 rounded-card border bg-panel p-3 text-left transition-colors hover:bg-surface focus-visible:outline-brand ${
                selected ? "border-brand ring-1 ring-brand" : "border-line"
              }`}
            >
              <span className="flex items-center gap-1.5 text-[11px] text-ink-muted">
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: tile.dot }}
                />
                {tile.label}
              </span>
              <span className="text-[20px] leading-none text-ink">
                {list.loading && count === undefined ? "…" : num(count ?? 0)}
              </span>
            </button>
          );
        })}
      </div>
      <Card className="flex flex-col gap-3 p-4">
        <CardHeader
          title="Catalog availability"
          subtitle="Product counts grouped by current inventory status across connected organizations"
        />
        {list.loading ? (
          <div className="skeleton h-16 rounded-lg" />
        ) : list.error ? (
          <p
            role="alert"
            className="rounded-lg bg-danger-soft px-3 py-3 text-center text-[11px] text-danger"
          >
            Catalog availability could not be loaded. Check the table error
            below and retry.
          </p>
        ) : stockMixTotal > 0 ? (
          <>
            <div
              className="flex h-3 overflow-hidden rounded-full bg-surface"
              role="img"
              aria-label={stockMix
                .map((item) => `${item.label}: ${item.value}`)
                .join(", ")}
            >
              {stockMix
                .filter((item) => item.value > 0)
                .map((item) => (
                  <span
                    key={item.label}
                    className={item.className}
                    style={{ width: `${(item.value / stockMixTotal) * 100}%` }}
                  />
                ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {stockMix.map((item) => (
                <div
                  key={item.label}
                  className="rounded-lg bg-surface px-3 py-2"
                >
                  <p className="flex items-center gap-1.5 text-[10px] text-ink-muted">
                    <i className={`h-2 w-2 rounded-full ${item.className}`} />
                    {item.label}
                  </p>
                  <p className="mt-1 text-[16px] font-bold text-ink tabular-nums">
                    {num(item.value)}
                  </p>
                  <p className="text-[9px] text-ink-faint">
                    {stockMixTotal
                      ? `${((item.value / stockMixTotal) * 100).toFixed(1)}% of products`
                      : "—"}
                  </p>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="rounded-lg bg-surface px-3 py-4 text-center text-[11px] text-ink-muted">
            No product availability summary is available.
          </p>
        )}
      </Card>
      <p className="-mt-2 text-[11px] text-ink-muted">
        Counts are products, based on current stock and each product’s reorder
        threshold. Inventory is read from each connected organization database.
      </p>

      <FilterBar
        search={search}
        onSearch={change(setSearch)}
        searchPlaceholder="Search by name, SKU or ID…"
        hasFilters={hasFilters}
        onClear={reset}
        selects={[
          {
            label: "Category",
            value: category,
            onChange: change(setCategory),
            options: [
              ["all", "All categories"],
              ...categoryNames.map((n) => [n, n]),
            ],
          },
          {
            label: "Organization",
            value: org,
            onChange: change(setOrg),
            options: [
              ["all", "All organizations"],
              ...(orgs.data?.data ?? []).map((o) => [o.id, o.name]),
            ],
          },
          {
            label: "Stock status",
            value: stock,
            onChange: change(setStock),
            options: [
              ["all", "All stock statuses"],
              ["in_stock", "In stock"],
              ["low_stock", "Low stock"],
              ["out_of_stock", "Out of stock"],
            ],
          },
        ]}
        extra={
          <div className="w-48">
            <Field label="Lifecycle" htmlFor="life">
              <Select
                id="life"
                value={lifecycle}
                onChange={(e) => change(setLifecycle)(e.target.value)}
              >
                <option value="active">Active products</option>
                <option value="inactive">Inactive / discontinued</option>
                <option value="all">All products</option>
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
            icon={Package}
            title={
              lifecycle === "inactive"
                ? "No discontinued products"
                : hasFilters
                  ? "No products match your filters"
                  : "No products yet"
            }
            message={
              lifecycle === "inactive"
                ? "Products marked inactive will be listed here."
                : "Products from connected organizations will appear here."
            }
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

      <ProductDetailModal
        product={viewProduct}
        onClose={() => setViewProduct(null)}
      />
    </>
  );
}
