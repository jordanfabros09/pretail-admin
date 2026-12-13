import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ChevronRight,
  Building2,
  Package,
  Users,
  ContactRound,
  BadgeDollarSign,
  FileText,
  Boxes,
  Truck,
  ClipboardList,
  History,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock3,
  ShoppingBag,
  UserRoundCheck,
  CreditCard,
  RotateCcw,
  Factory,
  ClipboardCheck,
  Route,
} from "lucide-react";
import Card, { CardHeader } from "../components/ui/Card";
import Button from "../components/ui/Button";
import Badge from "../components/ui/Badge";
import Tabs from "../components/ui/Tabs";
import DataTable from "../components/ui/DataTable";
import { EmptyState, ErrorState, Spinner } from "../components/ui/States";
import SalesBars from "../components/charts/SalesBars";
import useQuery from "../hooks/useQuery";
import { companyOrgApi } from "../lib/companyOrgApi";
import { org1Api } from "../lib/org1Api";
import { org2Api } from "../lib/org2Api";
import { org3Api } from "../lib/org3Api";
import { overviewCalls } from "../lib/prefetchOrganization";
import { toCsv, downloadCsv } from "../lib/csv";
import { formatShortDateTime, money, moneyCompact, num } from "../lib/format";
import {
  buildMonthlySalesRows,
  firstDayOfMonthOffset,
} from "../lib/monthlySales";
import { localISO } from "../lib/dates";
import { StockBadge } from "../components/ui/Badges";

const BASE_TABS = [
  "Overview",
  "Products",
  "Customers",
  "Suppliers",
  "Transactions",
  "Inventory",
  "Reports",
];
const CLOTHING_TABS = [...BASE_TABS, "Purchases", "Activity"];
const FURNITURE_TABS = [
  ...BASE_TABS,
  "Materials",
  "Purchases",
  "Manufacturing",
  "Production Materials",
  "Inventory Movements",
  "Deliveries",
  "Delivery Events",
  "Drivers",
  "Vehicles",
  "Quality",
  "Activity",
];
const today = () => localISO();
const listData = (response) =>
  Array.isArray(response?.data) ? response.data : [];
const titleCase = (value) =>
  String(value ?? "")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

function Metric({ icon: Icon, label, value, note }) {
  return (
    <Card className="flex flex-col gap-1.5 p-4">
      <div className="flex items-center justify-between text-[11px] text-ink-muted">
        {label}
        <Icon size={16} className="text-brand" />
      </div>
      <p className="text-[22px] leading-none text-ink">{value}</p>
      {note && <p className="text-[10px] text-ink-muted">{note}</p>}
    </Card>
  );
}

const METRIC_TONES = {
  blue: "bg-brand-wash text-brand",
  green: "bg-success-soft text-success",
  amber: "bg-warning-soft text-warning",
  red: "bg-danger-soft text-danger",
  violet: "bg-violet-soft text-violet",
  neutral: "bg-surface text-ink-muted",
};

function InsightGrid({ items, className = "" }) {
  return (
    <div className={`grid grid-cols-2 gap-3 xl:grid-cols-4 ${className}`}>
      {items.map((item) => (
        <Card
          key={item.label}
          className="flex min-w-0 items-center gap-3 p-3.5"
        >
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${METRIC_TONES[item.tone || "blue"]}`}
          >
            {item.Icon ? (
              <item.Icon size={16} />
            ) : (
              <span className="text-[13px] font-bold">
                {item.label.slice(0, 1)}
              </span>
            )}
          </span>
          <span className="min-w-0">
            <b className="block truncate text-[18px] leading-tight text-ink tabular-nums">
              {item.value}
            </b>
            <span className="block truncate text-[10px] text-ink-muted">
              {item.label}
            </span>
            {item.note && (
              <span className="block truncate text-[9px] text-ink-faint">
                {item.note}
              </span>
            )}
          </span>
        </Card>
      ))}
    </div>
  );
}

function DistributionBar({ items }) {
  const total = items.reduce((sum, item) => sum + Number(item.value || 0), 0);
  return (
    <div className="space-y-2.5">
      <div className="flex h-2 overflow-hidden rounded-full bg-surface">
        {items
          .filter((item) => Number(item.value) > 0)
          .map((item) => (
            <span
              key={item.label}
              className={`h-full ${item.bar}`}
              style={{
                width: `${(Number(item.value) / Math.max(total, 1)) * 100}%`,
              }}
              title={`${item.label}: ${num(item.value)}`}
            />
          ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        {items.map((item) => (
          <span
            key={item.label}
            className="inline-flex items-center gap-1.5 text-[10px] text-ink-muted"
          >
            <i className={`h-2 w-2 rounded-full ${item.bar}`} />
            {item.label} <b className="text-ink">{num(item.value)}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

export default function OrganizationDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [tab, setTab] = useState("Overview");
  const [monthlyMonths, setMonthlyMonths] = useState(60);

  // The directory is usually already cached (Organizations page / Dashboard), so the page can open instantly.
  const peekDirectory = () => {
    const joined = companyOrgApi.peek("organizations");
    if (joined) return joined;
    const electronics = org1Api.peek("organizations");
    const clothing = org2Api.peek("organizations");
    const furniture = org3Api.peek("organizations");
    if (!electronics || !clothing || !furniture) return undefined;
    const tag = (response, source) =>
      listData(response).map((item) => ({ ...item, source }));
    return {
      data: [
        ...tag(electronics, "organization_1"),
        ...tag(clothing, "organization_2"),
        ...tag(furniture, "organization_3"),
      ],
    };
  };
  const directory = useQuery(() => companyOrgApi("organizations"), [], {
    peek: peekDirectory,
  });
  const organization = listData(directory.data).find((item) => item.id === id);
  const sourceKey = organization?.source || null;
  const isClothing = sourceKey === "organization_2";
  const isFurniture = sourceKey === "organization_3";
  const dataApi =
    sourceKey === "organization_1"
      ? org1Api
      : sourceKey === "organization_2"
        ? org2Api
        : sourceKey === "organization_3"
          ? org3Api
          : null;
  const tabs =
    sourceKey === "organization_2"
      ? CLOTHING_TABS
      : sourceKey === "organization_3"
        ? FURNITURE_TABS
        : BASE_TABS;

  // Only the tabs a person has actually opened load their data. Once opened, a tab stays loaded,
  // and anything already cached (or prefetched from the list) shows immediately.
  const [visited, setVisited] = useState(() => new Set(["Overview"]));
  const openTab = (name) => {
    setTab(name);
    setVisited((prev) => (prev.has(name) ? prev : new Set(prev).add(name)));
  };
  const needs = (...names) =>
    Boolean(dataApi) && names.some((name) => visited.has(name));
  const call = (resource, params) => ({
    loader: () => (dataApi ? dataApi(resource, params) : Promise.resolve(null)),
    peek: () => (dataApi ? dataApi.peek(resource, params) : undefined),
  });
  const [overviewCall, , inventoryCall, transactionsCall] = overviewCalls().map(
    ([resource, params]) => call(resource, params),
  );
  const historyCall = call("dashboard-transactions", {
    from: firstDayOfMonthOffset(monthlyMonths - 1),
    to: today(),
  });

  const overview = useQuery(overviewCall.loader, [id, sourceKey], {
    peek: overviewCall.peek,
    enabled: needs("Overview"),
  });
  const historyTransactions = useQuery(
    historyCall.loader,
    [id, sourceKey, monthlyMonths],
    { peek: historyCall.peek, enabled: needs("Overview") },
  );
  const inventory = useQuery(inventoryCall.loader, [id, sourceKey], {
    peek: inventoryCall.peek,
    enabled: needs("Overview", "Inventory"),
  });
  const transactions = useQuery(transactionsCall.loader, [id, sourceKey], {
    peek: transactionsCall.peek,
    enabled: needs("Overview", "Transactions"),
  });
  const productsCall = call("products", { page: 1, limit: 100 });
  const products = useQuery(productsCall.loader, [id, sourceKey], {
    peek: productsCall.peek,
    enabled: needs("Products"),
  });
  const customersCall = call("customers", { page: 1, limit: 100 });
  const customers = useQuery(customersCall.loader, [id, sourceKey], {
    peek: customersCall.peek,
    enabled: needs("Customers"),
  });
  const customerKpisCall = call("customer-kpis");
  const customerKpis = useQuery(customerKpisCall.loader, [id, sourceKey], {
    peek: customerKpisCall.peek,
    enabled: needs("Customers"),
  });
  const transactionKpisCall = call("transaction-kpis");
  const transactionKpis = useQuery(
    transactionKpisCall.loader,
    [id, sourceKey],
    {
      peek: transactionKpisCall.peek,
      enabled: needs("Overview", "Transactions"),
    },
  );
  const suppliersCall = call("suppliers", { page: 1, limit: 100 });
  const suppliers = useQuery(suppliersCall.loader, [id, sourceKey], {
    peek: suppliersCall.peek,
    enabled: needs("Suppliers"),
  });
  const reportsCall = call("reports");
  const reports = useQuery(reportsCall.loader, [id, sourceKey], {
    peek: reportsCall.peek,
    enabled: needs("Reports", "Purchases"),
  });
  const purchasesCall = call("purchases", { page: 1, limit: 100 });
  const purchases = useQuery(purchasesCall.loader, [id, sourceKey], {
    peek: purchasesCall.peek,
    enabled: (isClothing || isFurniture) && visited.has("Purchases"),
  });
  const manufacturingCall = call("manufacturing", { page: 1, limit: 100 });
  const manufacturing = useQuery(manufacturingCall.loader, [id, sourceKey], {
    peek: manufacturingCall.peek,
    enabled:
      isFurniture && (visited.has("Manufacturing") || visited.has("Overview")),
  });
  const productionMaterialsCall = call("production-materials", {
    page: 1,
    limit: 100,
  });
  const productionMaterials = useQuery(
    productionMaterialsCall.loader,
    [id, sourceKey],
    {
      peek: productionMaterialsCall.peek,
      enabled: isFurniture && visited.has("Production Materials"),
    },
  );
  const inventoryMovementsCall = call("inventory-movements", {
    page: 1,
    limit: 100,
  });
  const inventoryMovements = useQuery(
    inventoryMovementsCall.loader,
    [id, sourceKey],
    {
      peek: inventoryMovementsCall.peek,
      enabled: isFurniture && visited.has("Inventory Movements"),
    },
  );
  const materialsCall = call("raw-materials", { page: 1, limit: 100 });
  const materials = useQuery(materialsCall.loader, [id, sourceKey], {
    peek: materialsCall.peek,
    enabled: isFurniture && visited.has("Materials"),
  });
  const deliveriesCall = call("deliveries", { page: 1, limit: 100 });
  const deliveries = useQuery(deliveriesCall.loader, [id, sourceKey], {
    peek: deliveriesCall.peek,
    enabled:
      isFurniture && (visited.has("Deliveries") || visited.has("Overview")),
  });
  const deliveryEventsCall = call("delivery-events", { page: 1, limit: 100 });
  const deliveryEvents = useQuery(deliveryEventsCall.loader, [id, sourceKey], {
    peek: deliveryEventsCall.peek,
    enabled: isFurniture && visited.has("Delivery Events"),
  });
  const driversCall = call("drivers", { page: 1, limit: 100 });
  const drivers = useQuery(driversCall.loader, [id, sourceKey], {
    peek: driversCall.peek,
    enabled: isFurniture && visited.has("Drivers"),
  });
  const vehiclesCall = call("vehicles", { page: 1, limit: 100 });
  const vehicles = useQuery(vehiclesCall.loader, [id, sourceKey], {
    peek: vehiclesCall.peek,
    enabled: isFurniture && visited.has("Vehicles"),
  });
  const qualityCall = call("quality", { page: 1, limit: 100 });
  const quality = useQuery(qualityCall.loader, [id, sourceKey], {
    peek: qualityCall.peek,
    enabled: isFurniture && visited.has("Quality"),
  });
  const activityCall = call("activity", { page: 1, limit: 100 });
  const activity = useQuery(activityCall.loader, [id, sourceKey], {
    peek: activityCall.peek,
    enabled: (isClothing || isFurniture) && visited.has("Activity"),
  });

  useEffect(() => {
    if (!tabs.includes(tab)) setTab("Overview");
  }, [sourceKey, tab, tabs]);

  const summary = overview.data;
  const productRows = listData(products.data);
  const customerRows = listData(customers.data);
  const supplierRows = listData(suppliers.data);
  const transactionRows = listData(transactions.data);
  const inventoryRows = listData(inventory.data);
  const purchaseRows = listData(purchases.data);
  const manufacturingRows = listData(manufacturing.data);
  const productionMaterialRows = listData(productionMaterials.data);
  const movementRows = listData(inventoryMovements.data);
  const materialRows = listData(materials.data);
  const deliveryRows = listData(deliveries.data);
  const deliveryEventRows = listData(deliveryEvents.data);
  const driverRows = listData(drivers.data);
  const vehicleRows = listData(vehicles.data);
  const qualityRows = listData(quality.data);
  const activityRows = listData(activity.data);
  const monthlyRows = useMemo(
    () =>
      buildMonthlySalesRows(listData(historyTransactions.data), monthlyMonths),
    [historyTransactions.data, monthlyMonths],
  );
  const hasSales = monthlyRows.some((row) => Number(row.net_sales) > 0);
  const productSummary = products.data?.summary || {};
  const customerSummary = customerKpis.data || {};
  const transactionSummary = transactionKpis.data || {};
  const reportSummary = reports.data || {};

  if (directory.loading)
    return <Spinner label="Loading organization directory…" />;
  if (directory.error)
    return <ErrorState message={directory.error} onRetry={directory.reload} />;
  if (!organization)
    return (
      <EmptyState
        icon={Building2}
        title="Organization not found"
        message="This organization is not present in the connected operational data sources."
        action={
          <Button onClick={() => navigate("/organizations")}>
            Back to organizations
          </Button>
        }
      />
    );
  if (!dataApi)
    return (
      <ErrorState
        message="This organization is listed centrally but its operational database is not connected yet."
        onRetry={() => navigate("/organizations")}
      />
    );

  const lowStockRows = inventoryRows
    .filter((row) => ["low_stock", "out_of_stock"].includes(row.stock_status))
    .slice(0, 6);
  const generateReport = async () => {
    if (!summary) return;
    let r = reports.data;
    try {
      r = r || (await dataApi("reports"));
    } catch {
      return;
    }
    if (!r) return;
    const metrics = [
      ["Organization", organization.name],
      ["Organization ID", organization.id],
      ["Report date", today()],
      ["Products", summary.productsCount],
      ["Customers", summary.customersCount],
      ["Sales revenue", r.sales?.amount],
      ["Gross profit", r.sales?.profit],
      ["Transactions", r.sales?.transactions],
      ["Units sold", r.sales?.units],
      ["Inventory units", r.inventory?.units],
      ["Inventory value", r.inventory?.value],
      ["Low-stock rows", r.inventory?.low_stock],
      ["Out-of-stock rows", r.inventory?.out_of_stock],
      ["Recorded purchase value", r.purchases?.amount],
    ];
    const parts = [
      toCsv(metrics, [
        { header: "Metric", value: (row) => row[0] },
        { header: "Value", value: (row) => row[1] },
      ]),
    ];
    if (summary.topProducts?.length)
      parts.push(
        toCsv(summary.topProducts, [
          { header: "Top product", value: (row) => row.product_name },
          { header: "Units sold", value: (row) => row.units },
          { header: "Revenue", value: (row) => row.revenue },
        ]),
      );
    downloadCsv(
      `${organization.short_code || "organization"}-report-${today()}.csv`,
      parts.join("\r\n\r\n"),
    );
  };

  const productColumns = [
    { key: "product_code", header: "Product ID" },
    {
      key: "name",
      header: "Product",
      render: (row) => (
        <div className="leading-tight">
          <p className="text-[12px] font-bold text-ink">{row.name}</p>
          <p className="text-[10px] text-ink-muted">
            {isFurniture ? `Slug ${row.slug || "—"}` : `SKU ${row.sku || "—"}`}
          </p>
        </div>
      ),
    },
    {
      key: "category_name",
      header: "Category",
      render: (row) => row.category_name || "—",
    },
    { key: "price", header: "Price", render: (row) => money(row.price) },
    {
      key: "stock_quantity",
      header: "Stock",
      render: (row) => num(row.stock_quantity),
    },
    {
      key: "stock_status",
      header: "Stock status",
      render: (row) => <StockBadge status={row.stock_status} />,
    },
  ];
  const customerColumns = [
    { key: "customer_code", header: "Customer ID" },
    {
      key: "full_name",
      header: "Customer",
      render: (row) => (
        <div className="leading-tight">
          <p className="text-[12px] text-ink">
            {row.full_name || "Unnamed customer"}
          </p>
          <p className="text-[10px] text-ink-muted">
            {row.email || "No email recorded"}
          </p>
        </div>
      ),
    },
    {
      key: "purchases",
      header: "Purchases",
      render: (row) => num(row.purchases),
    },
    {
      key: "total_spent",
      header: "Total spent",
      render: (row) => money(row.total_spent),
    },
    {
      key: "last_txn_at",
      header: "Last transaction",
      render: (row) => formatShortDateTime(row.last_txn_at),
    },
  ];
  const supplierColumns = [
    { key: "supplier_code", header: "Supplier ID" },
    { key: "supplier_name", header: "Supplier" },
    {
      key: "contact_person",
      header: "Contact",
      render: (row) => row.contact_person || "—",
    },
    { key: "email", header: "Email", render: (row) => row.email || "—" },
    { key: "phone", header: "Phone", render: (row) => row.phone || "—" },
    {
      key: "purchase_order_count",
      header: "Purchase orders",
      render: (row) => num(row.purchase_order_count),
    },
  ];
  const transactionColumns = [
    { key: "txn_code", header: "Transaction" },
    {
      key: "occurred_at",
      header: "Date",
      render: (row) => formatShortDateTime(row.occurred_at),
    },
    {
      key: "customer_name",
      header: "Customer",
      render: (row) => row.customer_name || "Walk-in customer",
    },
    {
      key: "first_product",
      header: "Product",
      render: (row) =>
        `${row.first_product || "—"}${row.item_count > 1 ? ` +${row.item_count - 1} more` : ""}`,
    },
    { key: "total", header: "Amount", render: (row) => money(row.total) },
    {
      key: "payment_method",
      header: "Payment",
      render: (row) => row.payment_method || "—",
    },
    {
      key: "status",
      header: "Status",
      render: (row) => {
        const label = row.display_status || row.status || "—";
        const normalized = String(row.status || "").toLowerCase();
        return (
          <Badge
            tone={
              normalized === "completed"
                ? "success"
                : normalized === "pending"
                  ? "warning"
                  : normalized === "cancelled" || normalized === "refunded"
                    ? "danger"
                    : "neutral"
            }
          >
            {label}
          </Badge>
        );
      },
    },
  ];
  const inventoryColumns = [
    {
      key: "name",
      header: "Product",
      render: (row) => (
        <div className="leading-tight">
          <p className="text-[12px] text-ink">{row.name}</p>
          <p className="text-[10px] text-ink-muted">
            {isFurniture ? `Slug ${row.slug || "—"}` : `SKU ${row.sku || "—"}`}
          </p>
        </div>
      ),
    },
    {
      key: "warehouse_name",
      header: "Location",
      render: (row) => row.warehouse_name || row.location || "—",
    },
    {
      key: "stock_quantity",
      header: "Current stock",
      render: (row) => num(row.stock_quantity),
    },
    {
      key: "reorder_threshold",
      header: "Threshold",
      render: (row) => num(row.reorder_threshold),
    },
    {
      key: "stock_status",
      header: "Status",
      render: (row) => <StockBadge status={row.stock_status} />,
    },
    {
      key: "last_movement_at",
      header: "Last updated",
      render: (row) => formatShortDateTime(row.last_movement_at),
    },
  ];
  const purchaseColumns = [
    { key: "purchase_order_no", header: "Purchase order" },
    {
      key: "purchase_date",
      header: "Date",
      render: (row) => formatShortDateTime(row.purchase_date),
    },
    { key: "supplier_name", header: "Supplier" },
    {
      key: "quantity_display",
      header: "Qty ordered",
      render: (row) =>
        row.quantity_display ||
        row.items?.reduce((sum, item) => sum + Number(item.quantity || 0), 0) ||
        row.total_units ||
        "—",
    },
    {
      key: "received_display",
      header: "Qty received",
      render: (row) =>
        row.received_display ||
        row.items?.reduce(
          (sum, item) => sum + Number(item.received_quantity || 0),
          0,
        ) ||
        "—",
    },
    {
      key: "total_amount",
      header: "Total cost",
      render: (row) => money(row.total_amount),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <Badge
          tone={
            row.status === "received"
              ? "success"
              : row.status === "cancelled"
                ? "danger"
                : "warning"
          }
        >
          {row.display_status || row.status || "—"}
        </Badge>
      ),
    },
  ];
  const materialColumns = [
    { key: "sku", header: "Material SKU" },
    { key: "name", header: "Raw material" },
    { key: "unit", header: "Unit" },
    {
      key: "quantity_on_hand",
      header: "On hand",
      render: (row) => num(row.quantity_on_hand),
    },
    {
      key: "reorder_level",
      header: "Reorder level",
      render: (row) => num(row.reorder_level),
    },
    {
      key: "unit_cost",
      header: "Unit cost",
      render: (row) => money(row.unit_cost),
    },
    {
      key: "stock_status",
      header: "Status",
      render: (row) => <StockBadge status={row.stock_status} />,
    },
  ];
  const manufacturingColumns = [
    { key: "production_number", header: "Production order" },
    { key: "product_name", header: "Product" },
    {
      key: "quantity_planned",
      header: "Planned",
      render: (row) => num(row.quantity_planned),
    },
    {
      key: "quantity_completed",
      header: "Completed",
      render: (row) => num(row.quantity_completed),
    },
    {
      key: "progress_percent",
      header: "Progress",
      render: (row) => `${num(row.progress_percent)}%`,
    },
    {
      key: "priority",
      header: "Priority",
      render: (row) => (
        <Badge
          tone={
            row.priority === "urgent" || row.priority === "high"
              ? "warning"
              : "neutral"
          }
        >
          {titleCase(row.priority || "normal")}
        </Badge>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <Badge
          tone={
            row.status === "completed"
              ? "success"
              : row.status === "cancelled"
                ? "danger"
                : "warning"
          }
        >
          {titleCase(row.status || "—")}
        </Badge>
      ),
    },
    {
      key: "due_date",
      header: "Due date",
      render: (row) => row.due_date || "—",
    },
  ];
  const productionMaterialColumns = [
    { key: "production_number", header: "Production order" },
    { key: "product_name", header: "Product" },
    { key: "material_sku", header: "Material SKU" },
    { key: "material_name", header: "Raw material" },
    {
      key: "quantity_required",
      header: "Required",
      render: (row) => `${num(row.quantity_required)} ${row.unit}`,
    },
    {
      key: "quantity_used",
      header: "Used",
      render: (row) => `${num(row.quantity_used)} ${row.unit}`,
    },
    {
      key: "remaining_quantity",
      header: "Remaining",
      render: (row) => `${num(row.remaining_quantity)} ${row.unit}`,
    },
  ];
  const movementColumns = [
    {
      key: "created_at",
      header: "Date / time",
      render: (row) => formatShortDateTime(row.created_at),
    },
    {
      key: "product_name",
      header: "Product",
      render: (row) => (
        <div className="leading-tight">
          <p className="text-[12px] text-ink">{row.product_name}</p>
          <p className="text-[10px] text-ink-muted">
            {isFurniture ? `Slug ${row.slug || "—"}` : `SKU ${row.sku || "—"}`}
          </p>
        </div>
      ),
    },
    {
      key: "movement_type",
      header: "Movement",
      render: (row) => (
        <Badge
          tone={
            row.quantity_delta > 0
              ? "success"
              : row.quantity_delta < 0
                ? "warning"
                : "neutral"
          }
        >
          {titleCase(row.movement_type)}
        </Badge>
      ),
    },
    {
      key: "quantity_delta",
      header: "Change",
      render: (row) =>
        `${row.quantity_delta > 0 ? "+" : ""}${num(row.quantity_delta)}`,
    },
    {
      key: "previous_quantity",
      header: "Before",
      render: (row) => num(row.previous_quantity),
    },
    {
      key: "new_quantity",
      header: "After",
      render: (row) => num(row.new_quantity),
    },
    { key: "actor_name", header: "Recorded by" },
    { key: "remarks", header: "Remarks", render: (row) => row.remarks || "—" },
  ];
  const deliveryEventColumns = [
    {
      key: "created_at",
      header: "Date / time",
      render: (row) => formatShortDateTime(row.created_at),
    },
    { key: "delivery_number", header: "Delivery" },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <Badge
          tone={
            ["delivered", "completed"].includes(row.status)
              ? "success"
              : ["failed", "cancelled", "returned"].includes(row.status)
                ? "danger"
                : "warning"
          }
        >
          {titleCase(row.status || "—")}
        </Badge>
      ),
    },
    { key: "message", header: "Update", render: (row) => row.message || "—" },
    {
      key: "location_text",
      header: "Location",
      render: (row) => row.location_text || "—",
    },
    { key: "actor_name", header: "Recorded by" },
  ];
  const driverColumns = [
    { key: "driver_name", header: "Driver" },
    { key: "phone", header: "Phone", render: (row) => row.phone || "—" },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <Badge
          tone={
            ["active", "available", "on_duty"].includes(row.status)
              ? "success"
              : "neutral"
          }
        >
          {titleCase(row.status || "—")}
        </Badge>
      ),
    },
    {
      key: "created_at",
      header: "Added",
      render: (row) => formatShortDateTime(row.created_at),
    },
  ];
  const vehicleColumns = [
    { key: "plate_number", header: "Plate number" },
    {
      key: "vehicle_type",
      header: "Vehicle type",
      render: (row) => titleCase(row.vehicle_type || "—"),
    },
    {
      key: "capacity_kg",
      header: "Capacity",
      render: (row) => `${num(row.capacity_kg)} kg`,
    },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <Badge
          tone={
            ["active", "available", "in_service"].includes(row.status)
              ? "success"
              : "neutral"
          }
        >
          {titleCase(row.status || "—")}
        </Badge>
      ),
    },
    {
      key: "created_at",
      header: "Added",
      render: (row) => formatShortDateTime(row.created_at),
    },
  ];
  const deliveryColumns = [
    { key: "delivery_number", header: "Delivery" },
    { key: "customer_name", header: "Customer" },
    {
      key: "address",
      header: "Destination",
      render: (row) => (
        <span className="block max-w-[220px] truncate" title={row.address}>
          {row.address}
        </span>
      ),
    },
    { key: "driver_name", header: "Driver" },
    { key: "vehicle_plate", header: "Vehicle" },
    {
      key: "scheduled_at",
      header: "Scheduled",
      render: (row) => formatShortDateTime(row.scheduled_at),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <Badge
          tone={
            ["delivered", "completed"].includes(row.status)
              ? "success"
              : ["failed", "cancelled", "returned"].includes(row.status)
                ? "danger"
                : "warning"
          }
        >
          {titleCase(row.status || "—")}
        </Badge>
      ),
    },
  ];
  const qualityColumns = [
    { key: "production_number", header: "Production order" },
    { key: "product_name", header: "Product" },
    { key: "inspector_name", header: "Inspector" },
    {
      key: "result",
      header: "Result",
      render: (row) => (
        <Badge
          tone={
            ["pass", "passed", "approved"].includes(row.result_value)
              ? "success"
              : ["fail", "failed", "rejected"].includes(row.result_value)
                ? "danger"
                : "neutral"
          }
        >
          {row.result || "—"}
        </Badge>
      ),
    },
    { key: "notes", header: "Notes", render: (row) => row.notes || "—" },
    {
      key: "checked_at",
      header: "Checked",
      render: (row) => formatShortDateTime(row.checked_at),
    },
  ];
  const activityColumns = [
    {
      key: "created_at",
      header: "Date / time",
      render: (row) => formatShortDateTime(row.created_at),
    },
    {
      key: "module",
      header: "Module",
      render: (row) => row.module || "System",
    },
    { key: "action", header: "Activity", render: (row) => row.action || "—" },
    {
      key: "actor_name",
      header: "Performed by",
      render: (row) => row.actor_name || "—",
    },
    {
      key: "entity_id",
      header: "Record",
      render: (row) =>
        row.entity_id ? String(row.entity_id).slice(0, 12) : "—",
    },
  ];

  return (
    <>
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-2 text-[11px] text-ink-muted"
      >
        <Link to="/organizations" className="hover:text-ink">
          Organizations
        </Link>
        <ChevronRight size={12} />
        <span className="text-brand">{organization.name}</span>
      </nav>

      <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-wash text-brand">
            <Building2 size={22} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[22px] text-ink">{organization.name}</h1>
              <Badge tone="success">Live connected</Badge>
            </div>
            <p className="text-[11px] text-ink-muted">
              Central ID: {organization.id} · Currency:{" "}
              {organization.currency_code || "PHP"} · Read-only source
            </p>
          </div>
        </div>
        <Button
          variant="primary"
          icon={FileText}
          onClick={generateReport}
          disabled={!summary}
        >
          Generate report
        </Button>
      </Card>

      <Tabs tabs={tabs} value={tab} onChange={openTab} />

      {tab === "Overview" &&
        (overview.loading ? (
          <Spinner label={`Loading ${organization.name} live data…`} />
        ) : overview.error ? (
          <ErrorState message={overview.error} onRetry={overview.reload} />
        ) : !summary ? (
          <EmptyState
            icon={Building2}
            title="No operational summary returned"
            message="The organization connection is active, but its database did not return a summary."
          />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              <Metric
                icon={Package}
                label="Products"
                value={num(summary.productsCount)}
              />
              <Metric
                icon={ContactRound}
                label="Customers"
                value={num(summary.customersCount)}
              />
              <Metric
                icon={BadgeDollarSign}
                label="Sales revenue"
                value={moneyCompact(summary.salesAmount)}
                note={`${num(summary.transactionCount)} completed transactions`}
              />
            </div>
            {isFurniture && (
              <InsightGrid
                className="xl:grid-cols-4"
                items={[
                  {
                    label: "Open production orders",
                    value: num(summary.openProductionOrders),
                    Icon: Factory,
                    tone: "violet",
                  },
                  {
                    label: "Completed production orders",
                    value: num(summary.completedProductionOrders),
                    Icon: CheckCircle2,
                    tone: "green",
                  },
                  {
                    label: "Pending deliveries",
                    value: num(summary.pendingDeliveries),
                    Icon: Truck,
                    tone: "amber",
                  },
                  {
                    label: "Deliveries in transit",
                    value: num(summary.deliveriesInTransit),
                    Icon: Route,
                    tone: "blue",
                  },
                ]}
              />
            )}
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="flex flex-col gap-3 p-[18px]">
                <CardHeader
                  title={`${organization.name} sales`}
                  subtitle={`Monthly completed sales · last ${monthlyMonths === 12 ? "12 months" : monthlyMonths === 36 ? "3 years" : "5 years"}`}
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
                    </div>
                  }
                />
                {historyTransactions.loading ? (
                  <Spinner />
                ) : historyTransactions.error ? (
                  <ErrorState
                    message={historyTransactions.error}
                    onRetry={historyTransactions.reload}
                  />
                ) : hasSales ? (
                  <SalesBars data={monthlyRows} height={190} />
                ) : (
                  <EmptyState
                    icon={BadgeDollarSign}
                    title="No completed sales yet"
                    message="The monthly sales chart will appear when completed transactions are recorded."
                  />
                )}
              </Card>
              <Card className="flex flex-col gap-3 p-[18px]">
                <CardHeader
                  title="Inventory alerts"
                  subtitle="Items at or below their reorder thresholds"
                />
                {inventory.loading ? (
                  <Spinner />
                ) : inventory.error ? (
                  <ErrorState
                    message={inventory.error}
                    onRetry={inventory.reload}
                  />
                ) : lowStockRows.length ? (
                  <ul className="divide-y divide-line">
                    {lowStockRows.map((row) => (
                      <li
                        key={row.id}
                        className="flex items-center justify-between gap-2 py-2 text-[11px]"
                      >
                        <span className="truncate text-ink-2">{row.name}</span>
                        <Badge
                          tone={
                            row.stock_status === "out_of_stock"
                              ? "danger"
                              : "warning"
                          }
                        >
                          {num(row.stock_quantity)} /{" "}
                          {num(row.reorder_threshold)}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    icon={Boxes}
                    title="No stock alerts"
                    message="Low-stock and out-of-stock products will appear here when recorded."
                  />
                )}
              </Card>
            </div>
            <Card className="flex flex-col gap-3 p-[18px]">
              <CardHeader
                title="Recent transactions"
                subtitle={`Latest sales from ${organization.name}`}
                action={
                  <Link
                    to="/transactions"
                    className="text-[11px] text-brand hover:underline"
                  >
                    Open transactions
                  </Link>
                }
              />
              <DataTable
                columns={transactionColumns}
                rows={transactionRows.slice(0, 5)}
                loading={transactions.loading}
                error={transactions.error}
                onRetry={transactions.reload}
                empty={
                  <EmptyState
                    icon={BadgeDollarSign}
                    title="No transactions yet"
                    message="New organization transactions will appear here automatically."
                  />
                }
              />
            </Card>
          </>
        ))}

      {tab === "Products" && (
        <>
          <InsightGrid
            items={[
              {
                label: "Products in catalog",
                value: num(productSummary.total ?? products.data?.count ?? 0),
                Icon: Package,
                tone: "blue",
              },
              {
                label: "In stock",
                value: num(productSummary.in_stock ?? 0),
                Icon: CheckCircle2,
                tone: "green",
              },
              {
                label: "Low stock",
                value: num(productSummary.low_stock ?? 0),
                Icon: AlertTriangle,
                tone: "amber",
              },
              {
                label: "Out of stock",
                value: num(productSummary.out_of_stock ?? 0),
                Icon: XCircle,
                tone: "red",
              },
            ]}
          />
          <Card className="p-4">
            <CardHeader
              title="Catalog stock mix"
              subtitle="Product availability across the organization"
            />
            <div className="mt-4">
              <DistributionBar
                items={[
                  {
                    label: "In stock",
                    value: productSummary.in_stock,
                    bar: "bg-success",
                  },
                  {
                    label: "Low stock",
                    value: productSummary.low_stock,
                    bar: "bg-warning",
                  },
                  {
                    label: "Out of stock",
                    value: productSummary.out_of_stock,
                    bar: "bg-danger",
                  },
                ]}
              />
            </div>
          </Card>
          <DataTable
            columns={productColumns}
            rows={productRows}
            loading={products.loading}
            error={products.error}
            onRetry={products.reload}
            empty={
              <EmptyState
                icon={Package}
                title="No products yet"
                message="Product records will appear here when added to the organization's catalog."
              />
            }
          />
        </>
      )}
      {tab === "Customers" && (
        <>
          <InsightGrid
            items={[
              {
                label: "Total customers",
                value: num(customerSummary.total ?? customers.data?.count ?? 0),
                Icon: ContactRound,
                tone: "blue",
              },
              {
                label: "New · 30 days",
                value: num(customerSummary.new_30d ?? 0),
                Icon: Users,
                tone: "green",
              },
              {
                label: "Active buyers · 30 days",
                value: num(customerSummary.active_30d ?? 0),
                Icon: UserRoundCheck,
                tone: "violet",
              },
              {
                label: isFurniture ? "Customer segments" : "VIP customers",
                value: isFurniture
                  ? "Not tracked"
                  : num(customerSummary.vip ?? 0),
                Icon: BadgeDollarSign,
                tone: "amber",
              },
            ]}
          />
          {isFurniture ? (
            <Card className="p-4">
              <CardHeader
                title="Customer segmentation unavailable"
                subtitle="The current Furniture schema stores customer profiles but does not define VIP or membership segments."
              />
            </Card>
          ) : (
            <Card className="p-4">
              <CardHeader
                title="Customer profile mix"
                subtitle="VIP and regular customer distribution"
              />
              <div className="mt-4">
                <DistributionBar
                  items={[
                    {
                      label: "VIP",
                      value: customerSummary.vip,
                      bar: "bg-violet",
                    },
                    {
                      label: "Regular / other",
                      value: Math.max(
                        0,
                        Number(customerSummary.total || 0) -
                          Number(customerSummary.vip || 0),
                      ),
                      bar: "bg-brand",
                    },
                  ]}
                />
              </div>
            </Card>
          )}
          <DataTable
            columns={customerColumns}
            rows={customerRows}
            loading={customers.loading || customerKpis.loading}
            error={customers.error || customerKpis.error}
            onRetry={() => {
              customers.reload();
              customerKpis.reload();
            }}
            empty={
              <EmptyState
                icon={ContactRound}
                title="No customers yet"
                message="Customer records will appear here when they are added to this organization."
              />
            }
          />
        </>
      )}
      {tab === "Suppliers" && (
        <>
          <InsightGrid
            items={[
              {
                label: "Supplier records",
                value: num(suppliers.data?.count ?? supplierRows.length),
                Icon: Truck,
                tone: "blue",
              },
              {
                label: "With purchase history",
                value: num(
                  supplierRows.filter(
                    (row) => Number(row.purchase_order_count || 0) > 0,
                  ).length,
                ),
                Icon: ShoppingBag,
                tone: "green",
                note: "Loaded supplier rows",
              },
              {
                label: "Purchase orders",
                value: num(
                  supplierRows.reduce(
                    (sum, row) => sum + Number(row.purchase_order_count || 0),
                    0,
                  ),
                ),
                Icon: ClipboardList,
                tone: "violet",
                note: "Across loaded supplier rows",
              },
              {
                label: "Recorded purchase value",
                value: moneyCompact(
                  supplierRows.reduce(
                    (sum, row) => sum + Number(row.purchase_amount || 0),
                    0,
                  ),
                ),
                Icon: BadgeDollarSign,
                tone: "amber",
                note: "Across loaded supplier rows",
              },
            ]}
          />
          <DataTable
            columns={supplierColumns}
            rows={supplierRows}
            loading={suppliers.loading}
            error={suppliers.error}
            onRetry={suppliers.reload}
            empty={
              <EmptyState
                icon={Truck}
                title="No suppliers yet"
                message="Supplier records will appear here when they are added to this organization."
              />
            }
          />
        </>
      )}
      {tab === "Transactions" && (
        <>
          <InsightGrid
            items={[
              {
                label: "Transactions",
                value: num(
                  transactionSummary.total_count ??
                    transactions.data?.count ??
                    0,
                ),
                Icon: CreditCard,
                tone: "blue",
              },
              {
                label: "Completed",
                value: num(transactionSummary.completed_count ?? 0),
                Icon: CheckCircle2,
                tone: "green",
              },
              {
                label: "Pending",
                value: num(transactionSummary.pending_count ?? 0),
                Icon: Clock3,
                tone: "amber",
              },
              {
                label: "Refunded / cancelled",
                value: num(transactionSummary.refunded_count ?? 0),
                Icon: RotateCcw,
                tone: "red",
              },
            ]}
          />
          <Card className="p-4">
            <CardHeader
              title="Transaction status mix"
              subtitle="Full organization history returned by the transaction summary"
            />
            <div className="mt-4">
              <DistributionBar
                items={[
                  {
                    label: "Completed",
                    value: transactionSummary.completed_count,
                    bar: "bg-success",
                  },
                  {
                    label: "Pending",
                    value: transactionSummary.pending_count,
                    bar: "bg-warning",
                  },
                  {
                    label: "Refunded / cancelled",
                    value: transactionSummary.refunded_count,
                    bar: "bg-danger",
                  },
                ]}
              />
            </div>
          </Card>
          <DataTable
            columns={transactionColumns}
            rows={transactionRows}
            loading={transactions.loading || transactionKpis.loading}
            error={transactions.error || transactionKpis.error}
            onRetry={() => {
              transactions.reload();
              transactionKpis.reload();
            }}
            empty={
              <EmptyState
                icon={BadgeDollarSign}
                title="No transactions yet"
                message="Sales transactions will appear here when available."
              />
            }
          />
        </>
      )}
      {tab === "Inventory" && (
        <>
          <InsightGrid
            items={[
              {
                label: "Units on hand",
                value: num(
                  summary?.inventoryUnits ??
                    inventory.data?.summary?.units ??
                    0,
                ),
                Icon: Boxes,
                tone: "blue",
              },
              {
                label: "Healthy units",
                value: num(summary?.healthyUnits ?? 0),
                Icon: CheckCircle2,
                tone: "green",
              },
              {
                label: "Low-stock products",
                value: num(summary?.lowStock ?? 0),
                Icon: AlertTriangle,
                tone: "amber",
              },
              {
                label: "Out of stock",
                value: num(summary?.outOfStock ?? 0),
                Icon: XCircle,
                tone: "red",
              },
            ]}
          />
          <Card className="p-4">
            <CardHeader
              title="Inventory availability"
              subtitle="Product counts at current reorder thresholds"
            />
            <div className="mt-4">
              <DistributionBar
                items={[
                  {
                    label: "Healthy",
                    value: Math.max(
                      0,
                      Number(summary?.productsCount || 0) -
                        Number(summary?.lowStock || 0) -
                        Number(summary?.outOfStock || 0),
                    ),
                    bar: "bg-success",
                  },
                  {
                    label: "Low stock",
                    value: summary?.lowStock,
                    bar: "bg-warning",
                  },
                  {
                    label: "Out of stock",
                    value: summary?.outOfStock,
                    bar: "bg-danger",
                  },
                ]}
              />
            </div>
          </Card>
          <DataTable
            columns={inventoryColumns}
            rows={inventoryRows}
            loading={inventory.loading}
            error={inventory.error}
            onRetry={inventory.reload}
            empty={
              <EmptyState
                icon={Boxes}
                title="No inventory records yet"
                message="Inventory records will appear here when available."
              />
            }
          />
        </>
      )}
      {tab === "Materials" && isFurniture && (
        <>
          <InsightGrid
            items={[
              {
                label: "Raw materials",
                value: num(
                  materials.data?.summary?.total ?? materialRows.length,
                ),
                Icon: Boxes,
                tone: "blue",
              },
              {
                label: "Materials with stock",
                value: num(materials.data?.summary?.in_stock),
                Icon: Package,
                tone: "green",
              },
              {
                label: "Low stock",
                value: num(materials.data?.summary?.low_stock),
                Icon: AlertTriangle,
                tone: "amber",
              },
              {
                label: "Out of stock",
                value: num(materials.data?.summary?.out_of_stock),
                Icon: XCircle,
                tone: "red",
              },
            ]}
          />
          <Card className="p-4">
            <CardHeader
              title="Raw-material stock health"
              subtitle="Manufacturing materials compared with their reorder levels"
            />
            <div className="mt-4">
              <DistributionBar
                items={[
                  {
                    label: "Healthy",
                    value: materialRows.filter(
                      (row) => row.stock_status === "in_stock",
                    ).length,
                    bar: "bg-success",
                  },
                  {
                    label: "Low stock",
                    value: materials.data?.summary?.low_stock,
                    bar: "bg-warning",
                  },
                  {
                    label: "Out of stock",
                    value: materials.data?.summary?.out_of_stock,
                    bar: "bg-danger",
                  },
                ]}
              />
            </div>
          </Card>
          <DataTable
            columns={materialColumns}
            rows={materialRows}
            loading={materials.loading}
            error={materials.error}
            onRetry={materials.reload}
            empty={
              <EmptyState
                icon={Boxes}
                title="No raw materials yet"
                message="Materials registered for furniture production will appear here."
              />
            }
          />
        </>
      )}
      {tab === "Purchases" && (
        <>
          <InsightGrid
            items={[
              {
                label: "Purchase orders",
                value: num(purchases.data?.count ?? purchaseRows.length),
                Icon: ClipboardList,
                tone: "blue",
              },
              {
                label: "Recorded value",
                value: moneyCompact(reportSummary.purchases?.amount ?? 0),
                Icon: BadgeDollarSign,
                tone: "violet",
              },
              {
                label:
                  reportSummary.purchases?.quantity_basis === "mixed_units"
                    ? "Quantities ordered"
                    : "Units ordered",
                value:
                  reportSummary.purchases?.quantity_basis === "mixed_units"
                    ? "Varies by unit"
                    : num(reportSummary.purchases?.ordered ?? 0),
                Icon: ShoppingBag,
                tone: "amber",
              },
              {
                label:
                  reportSummary.purchases?.quantity_basis === "mixed_units"
                    ? "Quantities received"
                    : "Units received",
                value:
                  reportSummary.purchases?.quantity_basis === "mixed_units"
                    ? "Varies by unit"
                    : num(reportSummary.purchases?.received ?? 0),
                Icon: CheckCircle2,
                tone: "green",
              },
            ]}
          />
          <Card className="p-4">
            <CardHeader
              title="Receiving progress"
              subtitle={
                reportSummary.purchases?.quantity_basis === "mixed_units"
                  ? "Raw material quantities are stored in different units and cannot be combined into one total."
                  : "Recorded units received against units ordered"
              }
            />
            {reportSummary.purchases?.quantity_basis === "mixed_units" ? (
              <p className="mt-3 rounded-lg bg-surface px-3 py-4 text-[11px] text-ink-muted">
                Review the quantities and units on each purchase order below.
                The Super Admin does not add unlike units such as kg, sheets,
                and pieces.
              </p>
            ) : (
              <div className="mt-4">
                <DistributionBar
                  items={[
                    {
                      label: "Received",
                      value: reportSummary.purchases?.received,
                      bar: "bg-success",
                    },
                    {
                      label: "Awaiting receipt",
                      value: Math.max(
                        0,
                        Number(reportSummary.purchases?.ordered || 0) -
                          Number(reportSummary.purchases?.received || 0),
                      ),
                      bar: "bg-warning",
                    },
                  ]}
                />
              </div>
            )}
          </Card>
          <DataTable
            columns={purchaseColumns}
            rows={purchaseRows}
            loading={purchases.loading || reports.loading}
            error={purchases.error || reports.error}
            onRetry={() => {
              purchases.reload();
              reports.reload();
            }}
            empty={
              <EmptyState
                icon={ClipboardList}
                title="No purchase orders yet"
                message={
                  isFurniture
                    ? "Raw-material purchase orders will appear here when recorded."
                    : "Purchase orders will appear here when recorded."
                }
              />
            }
          />
        </>
      )}
      {tab === "Manufacturing" && isFurniture && (
        <>
          <InsightGrid
            items={[
              {
                label: "Production orders",
                value: num(
                  manufacturing.data?.summary?.total ??
                    manufacturingRows.length,
                ),
                Icon: Factory,
                tone: "blue",
              },
              {
                label: "Open orders",
                value: num(manufacturing.data?.summary?.open),
                Icon: Clock3,
                tone: "amber",
              },
              {
                label: "Completed orders",
                value: num(manufacturing.data?.summary?.completed),
                Icon: CheckCircle2,
                tone: "green",
              },
              {
                label: "Overdue orders",
                value: num(manufacturing.data?.summary?.overdue),
                Icon: AlertTriangle,
                tone: "red",
              },
            ]}
          />
          <Card className="p-4">
            <CardHeader
              title="Production progress"
              subtitle="Completed units compared with planned production quantity"
            />
            <div className="mt-4">
              <DistributionBar
                items={[
                  {
                    label: "Completed units",
                    value: manufacturing.data?.summary?.completed_units,
                    bar: "bg-success",
                  },
                  {
                    label: "Remaining planned units",
                    value: Math.max(
                      0,
                      Number(manufacturing.data?.summary?.planned_units || 0) -
                        Number(
                          manufacturing.data?.summary?.completed_units || 0,
                        ),
                    ),
                    bar: "bg-warning",
                  },
                ]}
              />
            </div>
          </Card>
          <DataTable
            columns={manufacturingColumns}
            rows={manufacturingRows}
            loading={manufacturing.loading}
            error={manufacturing.error}
            onRetry={manufacturing.reload}
            empty={
              <EmptyState
                icon={Factory}
                title="No production orders yet"
                message="Furniture manufacturing orders will appear here when recorded."
              />
            }
          />
          {manufacturing.data?.raw_materials?.data?.length > 0 && (
            <Card className="p-4">
              <CardHeader
                title="Raw-material stock watch"
                subtitle="Current quantities against material reorder levels"
              />
              <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {manufacturing.data.raw_materials.data
                  .slice(0, 6)
                  .map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-line p-3"
                    >
                      <span className="min-w-0">
                        <b className="block truncate text-[12px] text-ink">
                          {item.name}
                        </b>
                        <span className="text-[10px] text-ink-muted">
                          {item.sku} · {item.unit}
                        </span>
                      </span>
                      <Badge
                        tone={
                          item.stock_status === "out_of_stock"
                            ? "danger"
                            : item.stock_status === "low_stock"
                              ? "warning"
                              : "success"
                        }
                      >
                        {num(item.quantity_on_hand)}
                      </Badge>
                    </div>
                  ))}
              </div>
            </Card>
          )}
        </>
      )}
      {tab === "Production Materials" && isFurniture && (
        <>
          <InsightGrid
            items={[
              {
                label: "Material requirement lines",
                value: num(
                  productionMaterials.data?.summary?.total ??
                    productionMaterialRows.length,
                ),
                Icon: Boxes,
                tone: "blue",
              },
              {
                label: "Production orders represented",
                value: num(
                  productionMaterials.data?.summary?.production_orders ??
                    new Set(
                      productionMaterialRows.map(
                        (row) => row.production_order_id,
                      ),
                    ).size,
                ),
                Icon: Factory,
                tone: "violet",
              },
            ]}
          />
          <Card className="p-4">
            <CardHeader
              title="Production material requirements"
              subtitle="Material quantities retain their individual units; unlike units are not combined."
            />
          </Card>
          <DataTable
            columns={productionMaterialColumns}
            rows={productionMaterialRows}
            loading={productionMaterials.loading}
            error={productionMaterials.error}
            onRetry={productionMaterials.reload}
            empty={
              <EmptyState
                icon={Boxes}
                title="No production material lines yet"
                message="Raw-material requirements linked to production orders will appear here."
              />
            }
          />
        </>
      )}
      {tab === "Inventory Movements" && isFurniture && (
        <>
          <InsightGrid
            items={[
              {
                label: "Movement records",
                value: num(
                  inventoryMovements.data?.count ?? movementRows.length,
                ),
                Icon: History,
                tone: "blue",
              },
              {
                label: "Stock increases",
                value: num(inventoryMovements.data?.summary?.stock_in),
                Icon: CheckCircle2,
                tone: "green",
              },
              {
                label: "Stock decreases",
                value: num(inventoryMovements.data?.summary?.stock_out),
                Icon: AlertTriangle,
                tone: "amber",
              },
              {
                label: "Net quantity change",
                value: num(
                  inventoryMovements.data?.summary?.net_quantity_change,
                ),
                Icon: Boxes,
                tone: "violet",
              },
            ]}
          />
          <DataTable
            columns={movementColumns}
            rows={movementRows}
            loading={inventoryMovements.loading}
            error={inventoryMovements.error}
            onRetry={inventoryMovements.reload}
            empty={
              <EmptyState
                icon={History}
                title="No inventory movements yet"
                message="Recorded stock changes will appear here."
              />
            }
          />
        </>
      )}
      {tab === "Deliveries" && isFurniture && (
        <>
          <InsightGrid
            items={[
              {
                label: "Total deliveries",
                value: num(
                  deliveries.data?.summary?.total ?? deliveryRows.length,
                ),
                Icon: Truck,
                tone: "blue",
              },
              {
                label: "Pending / scheduled",
                value: num(deliveries.data?.summary?.pending),
                Icon: Clock3,
                tone: "amber",
              },
              {
                label: "In transit",
                value: num(deliveries.data?.summary?.in_transit),
                Icon: Route,
                tone: "violet",
              },
              {
                label: "Delivered",
                value: num(deliveries.data?.summary?.delivered),
                Icon: CheckCircle2,
                tone: "green",
              },
            ]}
          />
          <Card className="p-4">
            <CardHeader
              title="Delivery status"
              subtitle="Current fulfillment status from the Furniture logistics system"
            />
            <div className="mt-4">
              <DistributionBar
                items={[
                  {
                    label: "Pending",
                    value: deliveries.data?.summary?.pending,
                    bar: "bg-warning",
                  },
                  {
                    label: "In transit",
                    value: deliveries.data?.summary?.in_transit,
                    bar: "bg-brand",
                  },
                  {
                    label: "Delivered",
                    value: deliveries.data?.summary?.delivered,
                    bar: "bg-success",
                  },
                  {
                    label: "Exceptions",
                    value: deliveries.data?.summary?.exceptions,
                    bar: "bg-danger",
                  },
                ]}
              />
            </div>
          </Card>
          <DataTable
            columns={deliveryColumns}
            rows={deliveryRows}
            loading={deliveries.loading}
            error={deliveries.error}
            onRetry={deliveries.reload}
            empty={
              <EmptyState
                icon={Truck}
                title="No deliveries yet"
                message="Delivery schedules and events will appear here when recorded."
              />
            }
          />
        </>
      )}
      {tab === "Delivery Events" && isFurniture && (
        <>
          <InsightGrid
            items={[
              {
                label: "Delivery events",
                value: num(
                  deliveryEvents.data?.count ?? deliveryEventRows.length,
                ),
                Icon: Route,
                tone: "blue",
              },
              {
                label: "Deliveries represented",
                value: num(
                  new Set(
                    deliveryEventRows
                      .map((row) => row.delivery_id)
                      .filter(Boolean),
                  ).size,
                ),
                Icon: Truck,
                tone: "violet",
                note: "Current page",
              },
              {
                label: "Location updates",
                value: num(
                  deliveryEventRows.filter((row) => row.location_text).length,
                ),
                Icon: Route,
                tone: "green",
                note: "Current page",
              },
            ]}
          />
          <DataTable
            columns={deliveryEventColumns}
            rows={deliveryEventRows}
            loading={deliveryEvents.loading}
            error={deliveryEvents.error}
            onRetry={deliveryEvents.reload}
            empty={
              <EmptyState
                icon={Route}
                title="No delivery events yet"
                message="Delivery status updates and location events will appear here."
              />
            }
          />
        </>
      )}
      {tab === "Drivers" && isFurniture && (
        <>
          <InsightGrid
            items={[
              {
                label: "Registered drivers",
                value: num(drivers.data?.summary?.total ?? driverRows.length),
                Icon: Truck,
                tone: "blue",
              },
              {
                label: "Active drivers",
                value: num(drivers.data?.summary?.active),
                Icon: CheckCircle2,
                tone: "green",
              },
              {
                label: "Other statuses",
                value: num(drivers.data?.summary?.inactive),
                Icon: Clock3,
                tone: "amber",
              },
            ]}
          />
          <DataTable
            columns={driverColumns}
            rows={driverRows}
            loading={drivers.loading}
            error={drivers.error}
            onRetry={drivers.reload}
            empty={
              <EmptyState
                icon={Truck}
                title="No drivers registered"
                message="Driver records from Furniture logistics will appear here."
              />
            }
          />
        </>
      )}
      {tab === "Vehicles" && isFurniture && (
        <>
          <InsightGrid
            items={[
              {
                label: "Registered vehicles",
                value: num(vehicles.data?.summary?.total ?? vehicleRows.length),
                Icon: Truck,
                tone: "blue",
              },
              {
                label: "Active vehicles",
                value: num(vehicles.data?.summary?.active),
                Icon: CheckCircle2,
                tone: "green",
              },
              {
                label: "Other statuses",
                value: num(vehicles.data?.summary?.inactive),
                Icon: Clock3,
                tone: "amber",
              },
            ]}
          />
          <DataTable
            columns={vehicleColumns}
            rows={vehicleRows}
            loading={vehicles.loading}
            error={vehicles.error}
            onRetry={vehicles.reload}
            empty={
              <EmptyState
                icon={Truck}
                title="No vehicles registered"
                message="Fleet records from Furniture logistics will appear here."
              />
            }
          />
        </>
      )}
      {tab === "Quality" && isFurniture && (
        <>
          <InsightGrid
            items={[
              {
                label: "Quality checks",
                value: num(quality.data?.summary?.total ?? qualityRows.length),
                Icon: ClipboardCheck,
                tone: "blue",
              },
              {
                label: "Passed / approved",
                value: num(quality.data?.summary?.passed),
                Icon: CheckCircle2,
                tone: "green",
              },
              {
                label: "Failed / rejected",
                value: num(quality.data?.summary?.failed),
                Icon: XCircle,
                tone: "red",
              },
              {
                label: "Production orders checked",
                value: num(
                  new Set(
                    qualityRows
                      .map((row) => row.production_order_id)
                      .filter(Boolean),
                  ).size,
                ),
                Icon: Factory,
                tone: "violet",
                note: "Current page",
              },
            ]}
          />
          <DataTable
            columns={qualityColumns}
            rows={qualityRows}
            loading={quality.loading}
            error={quality.error}
            onRetry={quality.reload}
            empty={
              <EmptyState
                icon={ClipboardCheck}
                title="No quality checks yet"
                message="Production quality inspections will appear here when recorded."
              />
            }
          />
        </>
      )}
      {tab === "Activity" && (
        <>
          <InsightGrid
            items={[
              {
                label: "Recorded events",
                value: num(activity.data?.count ?? activityRows.length),
                Icon: History,
                tone: "blue",
              },
              {
                label: "Sales events",
                value: num(
                  activityRows.filter(
                    (row) => String(row.module).toLowerCase() === "sales",
                  ).length,
                ),
                Icon: CreditCard,
                tone: "green",
                note: "Current page",
              },
              {
                label: "Inventory events",
                value: num(
                  activityRows.filter(
                    (row) => String(row.module).toLowerCase() === "inventory",
                  ).length,
                ),
                Icon: Boxes,
                tone: "amber",
                note: "Current page",
              },
              {
                label: "Other events",
                value: num(
                  activityRows.filter(
                    (row) =>
                      !["sales", "inventory"].includes(
                        String(row.module).toLowerCase(),
                      ),
                  ).length,
                ),
                Icon: History,
                tone: "violet",
                note: "Current page",
              },
            ]}
          />
          <DataTable
            columns={activityColumns}
            rows={activityRows}
            loading={activity.loading}
            error={activity.error}
            onRetry={activity.reload}
            empty={
              <EmptyState
                icon={History}
                title="No activity records yet"
                message="Audit events and stock movements will appear here when recorded."
              />
            }
          />
        </>
      )}
      {tab === "Reports" && (
        <>
          {reports.loading ? (
            <Spinner />
          ) : reports.error ? (
            <ErrorState message={reports.error} onRetry={reports.reload} />
          ) : reports.data ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="flex flex-col gap-3 p-[18px]">
                <CardHeader
                  title="Sales performance"
                  subtitle={
                    reports.data.sales?.profit == null
                      ? "Gross profit is not tracked in this organization database"
                      : reports.data.sales?.profit_is_estimate
                        ? "Gross profit is estimated using current product cost prices"
                        : "Live operational sales totals"
                  }
                />
                <div className="grid grid-cols-2 gap-4">
                  {[
                    ["Revenue", money(reports.data.sales?.amount)],
                    [
                      "Gross profit",
                      reports.data.sales?.profit == null
                        ? "Not tracked"
                        : money(reports.data.sales?.profit),
                    ],
                    ["Transactions", num(reports.data.sales?.transactions)],
                    ["Units sold", num(reports.data.sales?.units)],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <p className="text-[11px] text-ink-muted">{label}</p>
                      <p className="mt-1 text-[18px] font-semibold text-ink">
                        {value}
                      </p>
                    </div>
                  ))}
                </div>
              </Card>
              <Card className="flex flex-col gap-3 p-[18px]">
                <CardHeader
                  title="Inventory and purchasing"
                  subtitle={
                    isFurniture
                      ? "Finished-goods inventory value uses selling prices; purchasing represents raw materials, not finished products."
                      : "Current organization records"
                  }
                />
                <div className="grid grid-cols-2 gap-4">
                  {[
                    ["Inventory units", num(reports.data.inventory?.units)],
                    ["Inventory value", money(reports.data.inventory?.value)],
                    ["Low-stock rows", num(reports.data.inventory?.low_stock)],
                    ["Out of stock", num(reports.data.inventory?.out_of_stock)],
                    [
                      "Recorded purchase value",
                      reports.data.purchases?.available === false
                        ? "Not tracked"
                        : money(reports.data.purchases?.amount),
                    ],
                    [
                      "Units received",
                      reports.data.purchases?.available === false
                        ? "Not tracked"
                        : num(reports.data.purchases?.received),
                    ],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <p className="text-[11px] text-ink-muted">{label}</p>
                      <p className="mt-1 text-[16px] font-semibold text-ink">
                        {value}
                      </p>
                    </div>
                  ))}
                </div>
              </Card>
              <Card className="flex flex-col gap-3 p-[18px] lg:col-span-2">
                <CardHeader
                  title="Top products"
                  subtitle="Ranked by recorded sales revenue"
                />
                {summary?.topProducts?.length ? (
                  <ol className="divide-y divide-line">
                    {summary.topProducts.map((product, index) => (
                      <li
                        key={
                          product.product_key || product.product_key === 0
                            ? product.product_key
                            : index
                        }
                        className="flex items-center justify-between gap-3 py-2.5 text-[12px]"
                      >
                        <span>
                          <b className="mr-2 text-brand">#{index + 1}</b>
                          {product.product_name}
                        </span>
                        <span className="text-right">
                          <b>{money(product.revenue)}</b>
                          <span className="ml-3 text-ink-muted">
                            {num(product.units)} units
                          </span>
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <EmptyState
                    icon={Package}
                    title="No product sales yet"
                    message="Top products will appear when sales are recorded."
                  />
                )}
              </Card>
            </div>
          ) : (
            <EmptyState
              icon={Truck}
              title="No report data yet"
              message="Operational reporting data will appear here when available."
            />
          )}
        </>
      )}
    </>
  );
}
