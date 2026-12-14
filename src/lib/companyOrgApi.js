import { org1Api } from "./org1Api";
import { org2Api } from "./org2Api";
import { org3Api } from "./org3Api";
import { cachedGet, makeKey, peekCache } from "./apiCache";
import { selectAggregatedRows } from "./companyRows";

const SOURCES = [
  { key: "organization_1", api: org1Api },
  { key: "organization_2", api: org2Api },
  { key: "organization_3", api: org3Api },
];
const PAGE_SIZE = 100;
const ORG1_ID = "11111111-1111-4111-8111-111111111111";
const numericFields = [
  "salesAmount",
  "grossProfit",
  "transactionCount",
  "salesLines",
  "productsCount",
  "customersCount",
  "staffCount",
  "inventoryUnits",
  "healthyUnits",
  "lowStockUnits",
  "inventoryValue",
  "lowStock",
  "outOfStock",
  "purchaseAmount",
];
const sum = (rows, key) =>
  rows.reduce((total, row) => total + Number(row?.[key] || 0), 0);

async function sourceOrganizations(source) {
  const response = await source.api("organizations");
  return Array.isArray(response?.data)
    ? response.data.map((item) => ({ ...item, source: source.key }))
    : [];
}

async function chooseSources(organizationId) {
  if (!organizationId || organizationId === "all") return SOURCES;
  if (organizationId === ORG1_ID) return [SOURCES[0]];
  const results = await Promise.allSettled(
    SOURCES.slice(1).map((source) => sourceOrganizations(source)),
  );
  for (let index = 0; index < results.length; index += 1) {
    const result = results[index];
    if (
      result.status === "fulfilled" &&
      result.value.some((item) => item.id === organizationId)
    )
      return [SOURCES[index + 1]];
  }
  throw new Error(
    "The selected organization does not have a connected operational data source.",
  );
}

async function loadSourceRows(source, resource, params) {
  const filters = { ...params };
  delete filters.page;
  delete filters.limit;
  delete filters.organizationId;
  const tag = (rows) => rows.map((row) => ({ ...row, source: source.key }));
  const first = await source.api(resource, {
    ...filters,
    page: 1,
    limit: PAGE_SIZE,
  });
  if (Array.isArray(first)) return tag(first);
  const firstBatch = Array.isArray(first?.data) ? first.data : [];
  const expectedCount = Number(first?.count ?? firstBatch.length);
  const all = tag(firstBatch);
  if (firstBatch.length < PAGE_SIZE || all.length >= expectedCount) return all;
  // The first page told us the total, so every remaining page can be requested at once.
  const pages = Math.ceil(expectedCount / PAGE_SIZE);
  if (pages > 1000)
    throw new Error(`${resource} returned too many pages; narrow the query.`);
  const rest = await Promise.all(
    Array.from({ length: pages - 1 }, (_, i) =>
      source.api(resource, { ...filters, page: i + 2, limit: PAGE_SIZE }),
    ),
  );
  for (const response of rest)
    all.push(...tag(Array.isArray(response?.data) ? response.data : []));
  return all;
}

function mergeSummary(responses) {
  const summaries = responses.map((r) => r?.summary).filter(Boolean);
  if (!summaries.length) return undefined;
  const keys = new Set(summaries.flatMap((s) => Object.keys(s)));
  const output = {};
  for (const key of keys) {
    const values = summaries.map((s) => s[key]);
    if (values.every((v) => typeof v === "number"))
      output[key] = values.reduce((a, b) => a + b, 0);
    else if (values.some(Array.isArray))
      output[key] = [
        ...new Set(values.flatMap((v) => (Array.isArray(v) ? v : []))),
      ].sort();
    else output[key] = values[0];
  }
  return output;
}

function sortRows(resource, rows) {
  const dateField =
    resource === "transactions" || resource === "dashboard-transactions"
      ? "transaction_date"
      : resource === "customers"
        ? "last_txn_at"
        : resource === "activity" || resource === "audit-logs"
          ? "created_at"
          : resource === "suppliers"
            ? "supplier_name"
            : "created_at";
  return [...rows].sort((a, b) => {
    if (dateField === "supplier_name")
      return String(a[dateField] || "").localeCompare(
        String(b[dateField] || ""),
      );
    return String(b[dateField] || "").localeCompare(String(a[dateField] || ""));
  });
}

async function loadAll(source, resource, params) {
  const rows = await loadSourceRows(source, resource, params);
  return rows.map((row) => ({
    ...row,
    organization_id:
      row.organization_id ||
      row.org_id ||
      (source.key === "organization_1" ? ORG1_ID : row.organization_id),
  }));
}

async function collect(resource, params, sources) {
  const settled = await Promise.allSettled(
    sources.map((source) => loadAll(source, resource, params)),
  );
  const rows = [];
  const warnings = [];
  settled.forEach((result, index) => {
    if (result.status === "fulfilled") rows.push(...result.value);
    else
      warnings.push(
        `${sources[index].key}: ${result.reason?.message || "Connection failed"}`,
      );
  });
  if (rows.length === 0 && warnings.length)
    throw new Error(warnings.join(" · "));
  return { rows: sortRows(resource, rows), warnings };
}

function aggregateOverview(items) {
  if (!items.length) return null;
  const output = {
    organizationId: null,
    organizationName:
      items.length === 1
        ? items[0].organizationName
        : "All connected organizations",
    currency: "PHP",
  };
  for (const field of numericFields) output[field] = sum(items, field);
  const inventoryValueBases = new Set(
    items.map((item) => item.inventoryValueBasis || "cost_price"),
  );
  output.inventoryValueBasis =
    inventoryValueBases.size === 1 ? [...inventoryValueBases][0] : "mixed";
  if (output.inventoryValueBasis === "mixed") output.inventoryValue = null;
  const overviewQuantityBases = new Set(
    items.map((item) => item.purchaseQuantityBasis || "countable_units"),
  );
  const overviewQuantitySafe =
    overviewQuantityBases.size === 1 &&
    !overviewQuantityBases.has("mixed_units");
  output.purchaseQuantityBasis = overviewQuantitySafe
    ? [...overviewQuantityBases][0]
    : "mixed_units";
  output.unitsOrdered = overviewQuantitySafe
    ? sum(items, "unitsOrdered")
    : null;
  output.unitsReceived = overviewQuantitySafe
    ? sum(items, "unitsReceived")
    : null;
  output.grossProfitAvailable = items.every(
    (item) => item.grossProfitAvailable !== false && item.grossProfit != null,
  );
  if (!output.grossProfitAvailable) output.grossProfit = null;
  const top = new Map();
  for (const item of items) {
    for (const product of item.topProducts || []) {
      const key = `${item.organizationId || ""}:${product.product_key || product.product_name}`;
      const current = top.get(key) || {
        ...product,
        organization_id: item.organizationId,
        organization_name: item.organizationName,
      };
      current.units = Number(current.units || 0) + Number(product.units || 0);
      current.revenue =
        Number(current.revenue || 0) + Number(product.revenue || 0);
      top.set(key, current);
    }
  }
  output.topProducts = [...top.values()]
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);
  output.sourceCount = items.length;
  return output;
}

function aggregateReports(items) {
  const output = {
    organization_id: null,
    products_count: sum(items, "products_count"),
    sales: {
      amount: sum(
        items.map((r) => r.sales || {}),
        "amount",
      ),
      cost: sum(
        items.map((r) => r.sales || {}),
        "cost",
      ),
      profit: sum(
        items.map((r) => r.sales || {}),
        "profit",
      ),
      profit_available: items.every(
        (r) => r.sales?.profit_available !== false && r.sales?.profit != null,
      ),
      transactions: sum(
        items.map((r) => r.sales || {}),
        "transactions",
      ),
      units: sum(
        items.map((r) => r.sales || {}),
        "units",
      ),
      profit_is_estimate: items.some((r) => r.sales?.profit_is_estimate),
    },
    inventory: {},
    purchases: {
      available: items.every((r) => r.purchases?.available !== false),
    },
  };
  for (const key of [
    "units",
    "healthy_units",
    "low_stock_units",
    "low_stock",
    "out_of_stock",
  ])
    output.inventory[key] = sum(
      items.map((r) => r.inventory || {}),
      key,
    );
  const valueBases = new Set(
    items.map((r) => r.inventory?.value_basis || "cost_price"),
  );
  output.inventory.value_basis =
    valueBases.size > 1 ? "mixed" : [...valueBases][0];
  output.inventory.value =
    output.inventory.value_basis === "mixed"
      ? null
      : sum(
          items.map((r) => r.inventory || {}),
          "value",
        );
  if (output.inventory.value_basis === "mixed")
    output.inventory.value_note =
      "Inventory values use different valuation bases (cost price and selling price) and are not combined.";
  output.purchases.amount = sum(
    items.map((r) => r.purchases || {}),
    "amount",
  );
  const purchaseSourcesWithQuantities = items.filter(
    (r) => r.purchases?.available !== false,
  );
  const quantityBases = new Set(
    purchaseSourcesWithQuantities.map(
      (r) => r.purchases?.quantity_basis || "countable_units",
    ),
  );
  const quantityAggregationSafe =
    purchaseSourcesWithQuantities.length > 0 &&
    quantityBases.size === 1 &&
    !quantityBases.has("mixed_units");
  output.purchases.quantity_basis =
    purchaseSourcesWithQuantities.length === 0
      ? "unavailable"
      : quantityAggregationSafe
        ? [...quantityBases][0]
        : "mixed_units";
  output.purchases.ordered = quantityAggregationSafe
    ? sum(
        items.map((r) => r.purchases || {}),
        "ordered",
      )
    : null;
  output.purchases.received = quantityAggregationSafe
    ? sum(
        items.map((r) => r.purchases || {}),
        "received",
      )
    : null;
  if (!output.purchases.available)
    output.purchases.note =
      "Some connected organizations do not track purchase orders in their operational database.";
  if (!quantityAggregationSafe)
    output.purchases.quantity_note =
      "Quantities use different units across sources and are not added together.";
  if (!output.sales.profit_available) {
    output.sales.profit = null;
    // Some organizations (e.g. Furniture) do not record product costs. Report the profit of the organizations
    // that do, together with how much of the sales revenue that covers, instead of a blank card.
    const tracked = items.filter(
      (r) => r.sales?.profit_available !== false && r.sales?.profit != null,
    );
    if (tracked.length) {
      const salesOf = tracked.map((r) => r.sales);
      const amount = sum(salesOf, "amount");
      output.sales.partial = {
        amount,
        cost: sum(salesOf, "cost"),
        profit: sum(salesOf, "profit"),
        is_estimate: salesOf.some((x) => x.profit_is_estimate),
        sources: tracked.length,
        total_sources: items.length,
        coverage_percent:
          output.sales.amount > 0
            ? Math.round((amount / output.sales.amount) * 100)
            : 0,
      };
    }
  }
  return output;
}

async function loadObjectSources(resource, params, sources) {
  const settled = await Promise.allSettled(
    sources.map((source) => source.api(resource, params)),
  );
  const values = [];
  const warnings = [];
  settled.forEach((result, index) => {
    if (result.status === "fulfilled" && result.value)
      values.push({ value: result.value, source: sources[index] });
    else if (result.status === "rejected")
      warnings.push(
        `${sources[index].key}: ${result.reason?.message || "Connection failed"}`,
      );
  });
  if (!values.length && warnings.length) throw new Error(warnings.join(" · "));
  return { values, warnings };
}

async function companyOrganizations() {
  const settled = await Promise.allSettled(
    SOURCES.map((source) => sourceOrganizations(source)),
  );
  const data = [];
  const warnings = [];
  settled.forEach((result, index) => {
    if (result.status === "fulfilled") data.push(...result.value);
    else
      warnings.push(
        `${SOURCES[index].key}: ${result.reason?.message || "Connection failed"}`,
      );
  });
  return { count: data.length, data, warnings };
}

const DASHBOARD_KPI_FIELDS = [
  "total_count",
  "total_amount",
  "completed_count",
  "completed_amount",
  "pending_count",
  "pending_amount",
  "refunded_count",
  "refunded_amount",
];

function addKpis(items) {
  return Object.fromEntries(
    DASHBOARD_KPI_FIELDS.map((key) => [
      key,
      sum(
        items.map((item) => item || {}),
        key,
      ),
    ]),
  );
}

function dashboardMonthRows(items, months) {
  const totals = new Map();
  for (const item of items) {
    for (const row of item.monthlyRows || []) {
      const key = String(row.month || "").slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(key)) continue;
      totals.set(key, (totals.get(key) || 0) + Number(row.net_sales || 0));
    }
  }
  const first = items
    .flatMap((item) => item.monthlyRows || [])
    .map((row) => String(row.month || "").slice(0, 7))
    .filter((key) => /^\d{4}-\d{2}$/.test(key))
    .sort()[0];
  const last = items
    .flatMap((item) => item.monthlyRows || [])
    .map((row) => String(row.month || "").slice(0, 7))
    .filter((key) => /^\d{4}-\d{2}$/.test(key))
    .sort()
    .at(-1);
  if (!first || !last) return [];
  const [startYear, startMonth] = first.split("-").map(Number);
  const [endYear, endMonth] = last.split("-").map(Number);
  const start = new Date(startYear, startMonth - 1, 1);
  const end = new Date(endYear, endMonth - 1, 1);
  const count = Math.min(120, Math.max(1, Number(months || 60)));
  const rows = [];
  const date = new Date(start);
  while (date <= end && rows.length < count) {
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    rows.push({ month: `${key}-01`, net_sales: totals.get(key) || 0 });
    date.setMonth(date.getMonth() + 1);
  }
  return rows;
}

async function loadCompanyDashboard(params = {}) {
  const settled = await Promise.allSettled(
    SOURCES.map((source) =>
      source.api("dashboard", {
        from: params.from,
        to: params.to,
        previousFrom: params.previousFrom,
        previousTo: params.previousTo,
        historyFrom: params.historyFrom,
        today: params.today,
        monthlyMonths: params.monthlyMonths || 60,
      }),
    ),
  );
  const successes = [];
  const warnings = [];
  settled.forEach((result, index) => {
    if (result.status === "fulfilled" && result.value?.organization)
      successes.push({ source: SOURCES[index], value: result.value });
    else
      warnings.push(
        `${SOURCES[index].key}: ${result.status === "rejected" ? result.reason?.message || "Connection failed" : "No dashboard summary returned"}`,
      );
  });
  if (params.organizationId === "all" && warnings.length) {
    throw new Error(
      `The dashboard could not load every connected organization: ${warnings.join(" · ")}`,
    );
  }

  const organizationOptions = successes.map(({ value }) => ({
    ...value.organization,
    source: value.organization.source,
  }));
  const allItems = successes.map(({ value }) => value);
  const selectedItems =
    params.organizationId && params.organizationId !== "all"
      ? allItems.filter(
          (item) => item.organization?.id === params.organizationId,
        )
      : allItems;
  const overviewItems = selectedItems
    .map((item) => item.overview)
    .filter(Boolean);
  const overview = aggregateOverview(overviewItems);
  if (overview && overviewItems.length === 1)
    overview.organizationId = overviewItems[0].organizationId;
  const monthlyRows = dashboardMonthRows(
    selectedItems,
    params.monthlyMonths || 60,
  );
  const statusKeys = ["completed", "pending", "cancelled", "refunded"];
  const statusCounts = Object.fromEntries(
    statusKeys.map((key) => [
      key,
      selectedItems.reduce(
        (total, item) => total + Number(item.statusCounts?.[key] || 0),
        0,
      ),
    ]),
  );
  const hourly = new Array(24).fill(0);
  for (const item of selectedItems) {
    for (const row of item.todayHourly || []) {
      const hour = Number(row.hour);
      if (Number.isInteger(hour) && hour >= 0 && hour < 24)
        hourly[hour] += Number(row.txn_count || 0);
    }
  }
  const recent = selectedItems
    .flatMap((item) => item.recentTransactions || [])
    .sort((a, b) =>
      String(b.transaction_date || b.occurred_at || "").localeCompare(
        String(a.transaction_date || a.occurred_at || ""),
      ),
    )
    .slice(0, 5);
  const performance = selectedItems
    .map((item) => item.performance)
    .filter(Boolean);

  if (!selectedItems.length) {
    throw new Error(
      warnings.join(" · ") ||
        "The selected organization has no connected dashboard source.",
    );
  }
  return {
    organizationOptions: {
      count: organizationOptions.length,
      data: organizationOptions,
      warnings,
    },
    overview: overview ? { ...overview, warnings } : null,
    period: selectedItems.length
      ? { ...addKpis(selectedItems.map((item) => item.period)), warnings }
      : null,
    previousPeriod: selectedItems.some((item) => item.previousPeriod)
      ? {
          ...addKpis(selectedItems.map((item) => item.previousPeriod)),
          warnings,
        }
      : null,
    monthlyTransactions: {
      monthlyRows,
      statusCounts,
      count: statusKeys.reduce((total, key) => total + statusCounts[key], 0),
      warnings,
    },
    todayTransactions: {
      hourlyRows: hourly.map((txn_count, hour) => ({ hour, txn_count })),
      count: hourly.reduce((total, value) => total + value, 0),
      warnings,
    },
    recentTransactions: { count: recent.length, data: recent, warnings },
    performance,
    warnings,
  };
}

async function loadCompanyOrg(resource, params = {}) {
  if (resource === "organizations") return companyOrganizations();
  if (resource === "dashboard") return loadCompanyDashboard(params);
  let sources = await chooseSources(params.organizationId);
  // Electronics does not currently expose audit/activity events. Keep the supported
  // Clothing and Furniture feeds available without treating that known gap as a failure.
  if (resource === "purchases" || resource === "purchase-orders") {
    // Clothing purchases cover finished retail stock; Furniture purchases cover raw materials.
    sources = sources.filter((source) =>
      ["organization_2", "organization_3"].includes(source.key),
    );
    if (!sources.length)
      return {
        count: 0,
        data: [],
        warnings: [`${resource} is not exposed by this organization source.`],
      };
  }
  if (
    [
      "manufacturing",
      "production-materials",
      "raw-materials",
      "deliveries",
      "delivery-events",
      "drivers",
      "vehicles",
      "inventory-movements",
      "quality",
    ].includes(resource)
  ) {
    sources = sources.filter((source) => source.key === "organization_3");
    if (!sources.length)
      return {
        count: 0,
        data: [],
        warnings: [`${resource} is not exposed by this organization source.`],
      };
  }
  if (resource === "activity" || resource === "audit-logs") {
    sources = sources.filter((source) =>
      ["organization_2", "organization_3"].includes(source.key),
    );
    if (!sources.length)
      return {
        count: 0,
        data: [],
        warnings: [`${resource} is not exposed by this organization source.`],
      };
  }

  if (
    resource === "overview" ||
    resource === "reports" ||
    resource === "summary" ||
    resource === "transaction-kpis" ||
    resource === "customer-kpis" ||
    resource === "organization-performance"
  ) {
    const apiResource = resource === "summary" ? "summary" : resource;
    if (resource === "organization-performance") {
      const settled = await Promise.allSettled(
        sources.map(async (source) => {
          const [overview, kpis] = await Promise.all([
            source.api("overview"),
            source.api("transaction-kpis", {
              from: params.from,
              to: params.to,
            }),
          ]);
          return {
            organization_id: overview.organizationId,
            organization_name: overview.organizationName,
            product_count: Number(overview.productsCount || 0),
            inventory_units: Number(overview.inventoryUnits || 0),
            healthy_units: Number(overview.healthyUnits || 0),
            low_stock_units: Number(overview.lowStockUnits || 0),
            low_stock_products: Number(overview.lowStock || 0),
            out_of_stock_products: Number(overview.outOfStock || 0),
            net_sales: Number(kpis.completed_amount || 0),
            txn_count: Number(kpis.completed_count || 0),
          };
        }),
      );
      const rows = settled
        .filter((r) => r.status === "fulfilled")
        .map((r) => r.value);
      const errors = settled
        .filter((r) => r.status === "rejected")
        .map((r) => r.reason?.message || "Connection failed");
      if (!rows.length && errors.length) throw new Error(errors.join(" · "));
      return rows;
    }
    const { values, warnings } = await loadObjectSources(
      apiResource,
      params,
      sources,
    );
    if (resource === "overview") {
      const mapped = values.map(({ value }) => value);
      return { ...aggregateOverview(mapped), warnings };
    }
    if (resource === "reports" || resource === "summary") {
      return {
        ...aggregateReports(values.map(({ value }) => value)),
        source_details: values.map(({value, source}) => ({source: source.key, inventory: value.inventory, purchases: value.purchases})),
        warnings,
      };
    }
    if (resource === "transaction-kpis") {
      const keys = [
        "total_count",
        "total_amount",
        "completed_count",
        "completed_amount",
        "pending_count",
        "pending_amount",
        "refunded_count",
        "refunded_amount",
      ];
      return {
        ...Object.fromEntries(
          keys.map((key) => [
            key,
            sum(
              values.map(({ value }) => value),
              key,
            ),
          ]),
        ),
        warnings,
      };
    }
    const total = sum(
      values.map(({ value }) => value),
      "total",
    );
    const weightedLifetime = values.reduce(
      (acc, { value }) =>
        acc + Number(value.avg_lifetime || 0) * Number(value.total || 0),
      0,
    );
    const keys = ["new_30d", "active_30d"];
    const vipAvailable = values.every(
      ({ value }) => value.vip_available !== false && value.vip != null,
    );
    return {
      total,
      ...Object.fromEntries(
        keys.map((key) => [
          key,
          sum(
            values.map(({ value }) => value),
            key,
          ),
        ]),
      ),
      vip: vipAvailable
        ? sum(
            values.map(({ value }) => value),
            "vip",
          )
        : null,
      vip_available: vipAvailable,
      avg_lifetime: total ? weightedLifetime / total : 0,
      warnings,
    };
  }

  if (resource === "categories") {
    const settled = await Promise.allSettled(
      sources.map((source) => source.api("categories")),
    );
    const categories = [];
    const warnings = [];
    settled.forEach((result, index) => {
      if (result.status === "fulfilled")
        categories.push(...(Array.isArray(result.value) ? result.value : []));
      else
        warnings.push(
          `${sources[index].key}: ${result.reason?.message || "Connection failed"}`,
        );
    });
    if (!categories.length && warnings.length)
      throw new Error(warnings.join(" · "));
    return categories;
  }

  if (
    resource === "dashboard-transactions" &&
    params.limit &&
    !params.from &&
    !params.to
  ) {
    const settled = await Promise.allSettled(
      sources.map((source) => source.api(resource, { limit: params.limit })),
    );
    const rows = [];
    const warnings = [];
    settled.forEach((result, index) => {
      if (result.status === "fulfilled")
        rows.push(
          ...(Array.isArray(result.value?.data) ? result.value.data : []),
        );
      else
        warnings.push(
          `${sources[index].key}: ${result.reason?.message || "Connection failed"}`,
        );
    });
    if (!rows.length && warnings.length) throw new Error(warnings.join(" · "));
    return {
      count: rows.length,
      data: sortRows(resource, rows).slice(
        0,
        Math.max(1, Number(params.limit)),
      ),
      warnings,
    };
  }

  // Dated chart/history reads (monthly sales, today's activity) need the whole date-filtered set.
  // Every source returns that set in ONE unpaged call, so ask once per source. The old path asked
  // for 100 rows at a time (plus an extra summary call), and the Org 1 server re-reads the whole
  // date range for every page, which made the first dashboard load extremely slow.
  if (
    resource === "dashboard-transactions" &&
    params.page == null &&
    params.limit == null
  ) {
    const filters = { from: params.from, to: params.to };
    const settled = await Promise.allSettled(
      sources.map((source) => params.refresh ? source.api.fresh(resource, filters) : source.api(resource, filters)),
    );
    const rows = [];
    const warnings = [];
    settled.forEach((result, index) => {
      const source = sources[index];
      if (result.status === "fulfilled") {
        const list = Array.isArray(result.value?.data)
          ? result.value.data
          : Array.isArray(result.value)
            ? result.value
            : [];
        for (const row of list) {
          rows.push({
            ...row,
            source: source.key,
            organization_id:
              row.organization_id ||
              row.org_id ||
              (source.key === "organization_1" ? ORG1_ID : row.organization_id),
          });
        }
      } else
        warnings.push(
          `${source.key}: ${result.reason?.message || "Connection failed"}`,
        );
    });
    if (!rows.length && warnings.length) throw new Error(warnings.join(" · "));
    return { count: rows.length, data: sortRows(resource, rows), warnings };
  }

  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.min(5000, Math.max(1, Number(params.limit || 10)));
  // Users screen: only each organization's administrator accounts, never ordinary staff.
  const adminOnly = resource === "staff" && params.adminOnly;
  const [collected, summaries] = await Promise.all([
    collect(resource, params, sources),
    adminOnly
      ? Promise.resolve([])
      : Promise.all(
          sources.map(async (source) => {
            try {
              return await source.api(resource, {
                ...params,
                page: 1,
                limit: 1,
              });
            } catch {
              return null;
            }
          }),
        ),
  ]);
  const { warnings } = collected;
  const rows = adminOnly
    ? collected.rows.filter(
        (person) =>
          /admin/i.test(person.role || "") && !/super/i.test(person.role || ""),
      )
    : collected.rows;
  const summary = adminOnly
    ? {
        total: rows.length,
        active: rows.filter((person) => person.is_active).length,
        inactive: rows.filter((person) => !person.is_active).length,
      }
    : mergeSummary(summaries);
  // The monthly chart consumes the complete date-filtered transaction set.
  // Do not apply the generic default page size (10) unless the caller explicitly
  // requested pagination; otherwise older months silently appear as zero.
  const data = selectAggregatedRows(resource, params, rows, page, limit);
  return { count: rows.length, data, summary, warnings };
}

const companyKey = (resource, params = {}) =>
  makeKey("company", resource, params);

/** Company-wide API with caching. Underlying org calls are cached too, so overlapping screens share work. */
export function companyOrgApi(resource, params = {}) {
  return cachedGet(
    companyKey(resource, params),
    () => loadCompanyOrg(resource, params),
    {
      ttl:
        resource === "organizations"
          ? 5 * 60 * 1000
          : resource === "dashboard"
            ? 60 * 1000
            : undefined,
      force: Boolean(params.refresh),
      persist:
        resource === "organizations" ||
        resource === "overview" ||
        resource === "dashboard",
      cacheIf: (data) => !data?.warnings?.length,
    },
  );
}
/** Already-cached answer (fresh or stale) for the same call, or undefined. */
companyOrgApi.peek = (resource, params = {}) =>
  peekCache(companyKey(resource, params));

export async function organizationApiForId(id) {
  if (id === ORG1_ID) return { api: org1Api, source: "organization_1" };
  const results = await Promise.allSettled(
    SOURCES.slice(1).map(async (source) => ({
      source,
      directory: await source.api("organizations"),
    })),
  );
  for (const result of results) {
    if (
      result.status === "fulfilled" &&
      result.value.directory?.data?.some((item) => item.id === id)
    ) {
      return { api: result.value.source.api, source: result.value.source.key };
    }
  }
  throw new Error(
    "This organization does not have a connected operational data source.",
  );
}
