import { useState } from "react";
import { Eye, Package } from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import DataTable from "../components/ui/DataTable";
import Pagination from "../components/ui/Pagination";
import FilterBar from "../components/ui/FilterBar";
import { ProductStatusBadge } from "../components/ui/Badges";
import { Field, Select } from "../components/ui/Field";
import { EmptyState } from "../components/ui/States";
import ProductDetailModal from "../components/ProductDetailModal";
import useQuery from "../hooks/useQuery";
import useDebounce from "../hooks/useDebounce";
import { cleanSearch } from "../lib/db";
import { org1Api } from "../lib/org1Api";
import { formatDate, money, num } from "../lib/format";

const PAGE = 10;

export default function Products() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [org, setOrg] = useState("all");
  const [stock, setStock] = useState("all");
  const [lifecycle, setLifecycle] = useState("active");
  const [page, setPage] = useState(1);
  const [viewProduct, setViewProduct] = useState(null);
  const q = useDebounce(cleanSearch(search));

  const orgs = useQuery(
    async () => [
      {
        id: "11111111-1111-4111-8111-111111111111",
        name: "P Retail Co. - Electronics",
      },
    ],
    [],
  );
  const cats = useQuery(async () => org1Api("categories"), []);
  const categoryNames = [
    ...new Set(
      (Array.isArray(cats.data) ? cats.data : [])
        .map((c) => c.category_name)
        .filter(Boolean),
    ),
  ];

  const list = useQuery(
    () =>
      org1Api("products", {
        page,
        limit: PAGE,
        search: q,
        category: category === "all" ? "" : category,
        stock: stock === "all" ? "" : stock,
        lifecycle,
      }),
    [q, category, stock, lifecycle, page],
  );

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
          <p className="text-[10px] text-ink-muted">SKU {p.sku}</p>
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
      render: (p) => num(p.stock_quantity),
    },
    {
      key: "status",
      header: "Status",
      render: (p) => <ProductStatusBadge product={p} />,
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
        description="View Organization 1 product catalog, pricing, availability, and lifecycle status."
      />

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
              ...(orgs.data ?? []).map((o) => [o.id, o.name]),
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
                : "Products synchronized from Organization 1 will appear here."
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
