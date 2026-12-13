import { createClient } from "@supabase/supabase-js";
import { allRowsParallel, cached, cachedAuthorize } from "../_lib/serverCache.js";

const ORG1_ID = "11111111-1111-4111-8111-111111111111";

const mainUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const mainServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const org1Url = process.env.ORG1_SUPABASE_URL;
const org1ServiceKey = process.env.ORG1_SUPABASE_SERVICE_ROLE_KEY;

const clientOptions = {
  auth: { persistSession: false, autoRefreshToken: false },
};

const send = (res, status, body) => res.status(status).json(body);
const number = (v) => Number(v ?? 0);
const safeSearch = (value) =>
  String(value || "")
    .replace(/[%,()]/g, " ")
    .trim()
    .slice(0, 100);

function nextDayStartIso(dateValue) {
  const date = new Date(`${dateValue}T00:00:00+08:00`);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString();
}

// Created once per warm instance instead of on every request.
let sharedClients;
function clients() {
  if (sharedClients) return sharedClients;
  if (!mainUrl || !mainServiceKey || !org1Url || !org1ServiceKey) {
    throw new Error(
      "Server configuration is incomplete. Check your server environment variables.",
    );
  }

  sharedClients = {
    main: createClient(mainUrl, mainServiceKey, clientOptions),
    org1: createClient(org1Url, org1ServiceKey, clientOptions),
  };
  return sharedClients;
}

// A verified Super Admin is remembered briefly (never past the token's own expiry),
// so the three auth round-trips are not repeated on every one of the dashboard's parallel calls.
const AUTH_TTL_MS = 60 * 1000;

async function authorize(req, main) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  return cachedAuthorize(token, AUTH_TTL_MS, () => verifySuperAdmin(token, main));
}

async function verifySuperAdmin(token, main) {
  if (!token) return false;

  const {
    data: { user },
    error,
  } = await main.auth.getUser(token);
  if (error || !user) return false;

  const [
    { data: profile, error: profileError },
    { data: role, error: roleError },
  ] = await Promise.all([
    main
      .from("profiles")
      .select("id,is_active")
      .eq("id", user.id)
      .maybeSingle(),
    main.from("user_roles").select("role").eq("user_id", user.id).maybeSingle(),
  ]);

  return (
    !profileError &&
    !roleError &&
    profile?.is_active === true &&
    role?.role === "super_admin"
  );
}

async function rows(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data || [];
}

// Pages are requested in parallel waves instead of strictly one after another.
async function allRows(makeQuery, pageSize = 1000) {
  return allRowsParallel(
    (start, end) => rows(makeQuery().range(start, end)),
    pageSize,
  );
}

async function products(db, query) {
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 10)));
  const search = safeSearch(query.search);

  const buildProducts = () => {
    let q = db.from("products").select("*").eq("organization_id", ORG1_ID);

    if (search) {
      q = q.or(
        `product_name.ilike.%${search}%,sku.ilike.%${search}%,model_number.ilike.%${search}%`,
      );
    }

    if (query.lifecycle === "active") q = q.eq("status", "active");
    if (query.lifecycle === "inactive") q = q.neq("status", "active");

    return q.order("created_at", { ascending: false });
  };

  const list = await allRows(buildProducts);
  const ids = list.map((p) => p.id);

  const [dimensions, stockRows, warehouseRows] = await Promise.all([
    ids.length
      ? allRows(() =>
          db
            .from("dim_product")
            .select("product_id,category_name,brand_name")
            .eq("organization_id", ORG1_ID)
            .in("product_id", ids),
        )
      : [],
    ids.length
      ? allRows(() =>
          db
            .from("inventory")
            .select(
              "product_id,warehouse_id,current_stock,threshold,last_updated_at",
            )
            .eq("organization_id", ORG1_ID)
            .in("product_id", ids),
        )
      : [],
    ids.length
      ? allRows(() =>
          db
            .from("warehouses")
            .select("id,warehouse_name")
            .eq("organization_id", ORG1_ID),
        )
      : [],
  ]);

  const dimMap = new Map(dimensions.map((d) => [d.product_id, d]));
  const stockMap = new Map();
  const thresholdMap = new Map();
  const updatedMap = new Map();
  const warehouseNames = new Map(
    warehouseRows.map((w) => [w.id, w.warehouse_name]),
  );
  const warehouseStockMap = new Map();

  for (const item of stockRows) {
    const rowStock = number(item.current_stock);
    const rowThreshold = number(item.threshold);
    const perProduct = warehouseStockMap.get(item.product_id) || [];
    perProduct.push({
      warehouse_id: item.warehouse_id,
      warehouse_name: warehouseNames.get(item.warehouse_id) || "Warehouse",
      current_stock: rowStock,
      threshold: rowThreshold,
      stock_status:
        rowStock <= 0
          ? "out_of_stock"
          : rowStock <= rowThreshold
            ? "low_stock"
            : "in_stock",
    });
    warehouseStockMap.set(item.product_id, perProduct);

    stockMap.set(
      item.product_id,
      (stockMap.get(item.product_id) || 0) + number(item.current_stock),
    );

    thresholdMap.set(
      item.product_id,
      Math.max(thresholdMap.get(item.product_id) || 0, number(item.threshold)),
    );

    if (
      !updatedMap.has(item.product_id) ||
      String(item.last_updated_at) > String(updatedMap.get(item.product_id))
    ) {
      updatedMap.set(item.product_id, item.last_updated_at);
    }
  }

  let result = list.map((p) => {
    const stock = stockMap.get(p.id) || 0;
    const threshold = thresholdMap.get(p.id) || number(p.reorder_level);
    const d = dimMap.get(p.id) || {};

    return {
      ...p,
      product_code: p.sku,
      name: p.product_name,
      price: p.selling_price,
      organization_name: "P Retail Co. - Electronics",
      category_name: d.category_name || null,
      brand_name: d.brand_name || null,
      stock_quantity: stock,
      reorder_threshold: threshold,
      stock_status:
        stock <= 0
          ? "out_of_stock"
          : stock <= threshold
            ? "low_stock"
            : "in_stock",
      is_active: p.status === "active",
      last_movement_at: updatedMap.get(p.id) || p.updated_at,
      warehouse_stock: (warehouseStockMap.get(p.id) || []).sort((a, b) =>
        a.warehouse_name.localeCompare(b.warehouse_name),
      ),
    };
  });

  if (query.category && query.category !== "all") {
    result = result.filter((p) => p.category_name === query.category);
  }

  // Summary counts ignore the stock filter, so the tiles stay stable while the
  // person filters by one status. They follow the search, category and lifecycle.
  const summary = {
    total: result.length,
    in_stock: result.filter((p) => p.stock_status === "in_stock").length,
    low_stock: result.filter((p) => p.stock_status === "low_stock").length,
    out_of_stock: result.filter((p) => p.stock_status === "out_of_stock")
      .length,
  };

  if (query.stock && query.stock !== "all") {
    result = result.filter((p) => p.stock_status === query.stock);
  }

  const count = result.length;

  return {
    count,
    data: result.slice((page - 1) * limit, page * limit),
    summary,
  };
}

async function inventory(db, query) {
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 10)));

  const list = await allRows(() =>
    db
      .from("inventory")
      .select("*")
      .eq("organization_id", ORG1_ID)
      .order("last_updated_at", { ascending: false }),
  );

  const productIds = [...new Set(list.map((r) => r.product_id))];
  const warehouseIds = [...new Set(list.map((r) => r.warehouse_id))];

  const [productRows, warehouseRows] = await Promise.all([
    productIds.length
      ? allRows(() =>
          db
            .from("products")
            .select("id,sku,product_name,reorder_level,status,updated_at")
            .eq("organization_id", ORG1_ID)
            .in("id", productIds),
        )
      : [],
    warehouseIds.length
      ? allRows(() =>
          db
            .from("warehouses")
            .select("id,warehouse_name,location")
            .eq("organization_id", ORG1_ID)
            .in("id", warehouseIds),
        )
      : [],
  ]);

  const pm = new Map(productRows.map((p) => [p.id, p]));
  const wm = new Map(warehouseRows.map((w) => [w.id, w]));

  let result = list.map((r) => {
    const p = pm.get(r.product_id) || {};
    const stock = number(r.current_stock);
    const threshold = number(r.threshold ?? p.reorder_level);

    return {
      ...r,
      name: p.product_name || "Unknown product",
      sku: p.sku || "",
      product_name: p.product_name || "Unknown product",
      product_code: p.sku || "",
      organization_name: "P Retail Co. - Electronics",
      warehouse_name: wm.get(r.warehouse_id)?.warehouse_name || "",
      stock_quantity: stock,
      reorder_threshold: threshold,
      stock_status:
        stock <= 0
          ? "out_of_stock"
          : stock <= threshold
            ? "low_stock"
            : "in_stock",
      last_movement_at: r.last_updated_at,
    };
  });

  if (query.search) {
    const s = safeSearch(query.search).toLowerCase();
    result = result.filter((r) =>
      `${r.name} ${r.sku}`.toLowerCase().includes(s),
    );
  }

  if (query.stock && query.stock !== "all") {
    result = result.filter((r) => r.stock_status === query.stock);
  }

  const count = result.length;

  return {
    count,
    data: result.slice((page - 1) * limit, page * limit),
  };
}

async function transactions(db, query) {
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(5000, Math.max(1, Number(query.limit || 10)));

  let q = db
    .from("sales_transactions")
    .select("*", { count: "exact" })
    .eq("organization_id", ORG1_ID);

  if (query.from) q = q.gte("transaction_date", `${query.from}T00:00:00+08:00`);
  if (query.to) {
    const endExclusive = nextDayStartIso(query.to);
    if (endExclusive) q = q.lt("transaction_date", endExclusive);
  }
  if (query.status && query.status !== "all") q = q.eq("status", query.status);

  const search = safeSearch(query.search);
  if (search) q = q.ilike("transaction_no", `%${search}%`);

  const { data, error, count } = await q
    .order("transaction_date", { ascending: false })
    .range((page - 1) * limit, page * limit - 1);

  if (error) throw new Error(error.message);

  const list = data || [];
  const customerIds = [
    ...new Set(list.map((r) => r.customer_id).filter(Boolean)),
  ];
  const staffIds = [...new Set(list.map((r) => r.staff_id).filter(Boolean))];
  const txnIds = list.map((r) => r.id);

  const [customerRows, staffRows, itemRows, paymentRows] = await Promise.all([
    customerIds.length
      ? rows(
          db
            .from("customers")
            .select("id,first_name,last_name,email,phone")
            .eq("organization_id", ORG1_ID)
            .in("id", customerIds),
        )
      : [],
    staffIds.length
      ? rows(
          db
            .from("staff")
            .select("*")
            .eq("organization_id", ORG1_ID)
            .in("id", staffIds),
        )
      : [],
    txnIds.length
      ? rows(
          db
            .from("transaction_items")
            .select(
              "id,transaction_id,product_id,quantity,unit_price,line_total,products(product_name)",
            )
            .in("transaction_id", txnIds),
        )
      : [],
    txnIds.length
      ? rows(
          db
            .from("payments")
            .select("id,transaction_id,payment_method,amount,payment_status")
            .in("transaction_id", txnIds),
        )
      : [],
  ]);

  const cm = new Map(customerRows.map((c) => [c.id, c]));
  const sm = new Map(staffRows.map((s) => [s.id, s]));

  const result = list.map((t) => {
    const c = cm.get(t.customer_id);
    const s = sm.get(t.staff_id);
    const items = itemRows.filter((i) => i.transaction_id === t.id);
    const pays = paymentRows.filter((p) => p.transaction_id === t.id);

    return {
      ...t,
      txn_code: t.transaction_no,
      occurred_at: t.transaction_date,
      customer_name: c
        ? `${c.first_name || ""} ${c.last_name || ""}`.trim()
        : "Walk-in customer",
      customer_email: c?.email || "",
      staff_name:
        s?.full_name ||
        `${s?.first_name || ""} ${s?.last_name || ""}`.trim() ||
        "—",
      organization_name: "P Retail Co. - Electronics",
      item_count: items.length,
      first_product: items[0]?.products?.product_name || "—",
      discount: t.discount_amount,
      total: t.total_amount,
      payment_method: pays[0]?.payment_method || "—",
      payments: pays,
      items,
    };
  });

  const filtered =
    query.method && query.method !== "all"
      ? result.filter((t) => t.payment_method === query.method)
      : result;

  return {
    count:
      query.method && query.method !== "all" ? filtered.length : count || 0,
    data: filtered,
  };
}

async function customers(db, query) {
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(5000, Math.max(1, Number(query.limit || 10)));
  const search = safeSearch(query.search);

  const buildCustomers = () => {
    let q = db.from("customers").select("*").eq("organization_id", ORG1_ID);

    if (search) {
      q = q.or(
        `first_name.ilike.%${search}%,last_name.ilike.%${search}%,email.ilike.%${search}%,customer_code.ilike.%${search}%`,
      );
    }

    if (query.status && query.status !== "all") {
      q = q.eq("status", query.status);
    }

    return q.order("created_at", { ascending: false });
  };

  const list = await allRows(buildCustomers);
  const ids = list.map((c) => c.id);

  const txns = ids.length
    ? await allRows(() =>
        db
          .from("sales_transactions")
          .select("id,customer_id,total_amount,transaction_date,status")
          .eq("organization_id", ORG1_ID)
          .in("customer_id", ids),
      )
    : [];

  let result = list.map((c) => {
    const own = txns.filter((t) => t.customer_id === c.id);
    const completed = own.filter((t) => t.status === "completed");
    const last = own
      .slice()
      .sort((a, b) =>
        String(b.transaction_date).localeCompare(String(a.transaction_date)),
      )[0];

    return {
      ...c,
      full_name: `${c.first_name || ""} ${c.last_name || ""}`.trim(),
      purchases: own.length,
      total_spent: completed.reduce((n, t) => n + number(t.total_amount), 0),
      last_txn_at: last?.transaction_date || null,
      last_txn_total: last?.total_amount || 0,
      org_ids: [ORG1_ID],
      org_names: ["P Retail Co. - Electronics"],
    };
  });

  if (query.range && query.range !== "any") {
    const cutoff = Date.now() - Number(query.range) * 86400000;
    result = result.filter(
      (c) => c.last_txn_at && new Date(c.last_txn_at).getTime() >= cutoff,
    );
  }

  if (query.sort === "spend") {
    result.sort((a, b) => number(b.total_spent) - number(a.total_spent));
  } else if (query.sort === "name") {
    result.sort((a, b) => a.full_name.localeCompare(b.full_name));
  } else {
    result.sort((a, b) =>
      String(b.last_txn_at || "").localeCompare(String(a.last_txn_at || "")),
    );
  }

  const count = result.length;

  return {
    count,
    data: result.slice((page - 1) * limit, page * limit),
  };
}

async function suppliers(db, query) {
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(5000, Math.max(1, Number(query.limit || 10)));

  let q = db
    .from("suppliers")
    .select("*", { count: "exact" })
    .eq("organization_id", ORG1_ID);

  const search = safeSearch(query.search);

  if (search) {
    q = q.or(
      `supplier_name.ilike.%${search}%,supplier_code.ilike.%${search}%,email.ilike.%${search}%`,
    );
  }

  const { data, error, count } = await q
    .order("supplier_name")
    .range((page - 1) * limit, page * limit - 1);

  if (error) throw new Error(error.message);

  const list = data || [];
  const ids = list.map((s) => s.id);

  const orders = ids.length
    ? await allRows(() =>
        db
          .from("purchase_orders")
          .select("id,supplier_id,total_amount,status")
          .eq("organization_id", ORG1_ID)
          .in("supplier_id", ids),
      )
    : [];

  return {
    count: count || 0,
    data: list.map((s) => {
      const own = orders.filter((o) => o.supplier_id === s.id);

      return {
        ...s,
        purchase_order_count: own.length,
        purchase_amount: own.reduce((n, o) => n + number(o.total_amount), 0),
      };
    }),
  };
}

async function reports(db) {
  const [sales, inventoryRows, purchases, productRows] = await Promise.all([
    allRows(() =>
      db
        .from("fact_sales")
        .select(
          "transaction_id,quantity,sales_amount,cost_amount,profit,date_key",
        )
        .eq("organization_id", ORG1_ID),
    ),
    allRows(() =>
      db
        .from("inventory")
        .select("product_id,current_stock,threshold")
        .eq("organization_id", ORG1_ID),
    ),
    allRows(() =>
      db
        .from("fact_purchases")
        .select("qty_ordered,qty_received,line_total")
        .eq("organization_id", ORG1_ID),
    ),
    allRows(() =>
      db
        .from("products")
        .select("id,cost_price")
        .eq("organization_id", ORG1_ID),
    ),
  ]);

  const transactionCount = new Set(sales.map((r) => r.transaction_id)).size;

  return {
    organization_id: ORG1_ID,
    products_count: productRows.length,
    sales: {
      amount: sales.reduce((n, r) => n + number(r.sales_amount), 0),
      cost: sales.reduce((n, r) => n + number(r.cost_amount), 0),
      profit: sales.reduce((n, r) => n + number(r.profit), 0),
      transactions: transactionCount,
      units: sales.reduce((n, r) => n + number(r.quantity), 0),
    },
    inventory: {
      units: inventoryRows.reduce((n, r) => n + number(r.current_stock), 0),
      value: inventoryRows.reduce(
        (n, r) =>
          n +
          number(r.current_stock) *
            number(productRows.find((p) => p.id === r.product_id)?.cost_price),
        0,
      ),
      healthy_units: inventoryRows
        .filter((r) => number(r.current_stock) > number(r.threshold))
        .reduce((n, r) => n + number(r.current_stock), 0),
      low_stock_units: inventoryRows
        .filter(
          (r) =>
            number(r.current_stock) > 0 &&
            number(r.current_stock) <= number(r.threshold),
        )
        .reduce((n, r) => n + number(r.current_stock), 0),
      low_stock: inventoryRows.filter(
        (r) =>
          number(r.current_stock) > 0 &&
          number(r.current_stock) <= number(r.threshold),
      ).length,
      out_of_stock: inventoryRows.filter((r) => number(r.current_stock) <= 0)
        .length,
    },
    purchases: {
      amount: purchases.reduce((n, r) => n + number(r.line_total), 0),
      ordered: purchases.reduce((n, r) => n + number(r.qty_ordered), 0),
      received: purchases.reduce((n, r) => n + number(r.qty_received), 0),
    },
  };
}

async function organizations(db) {
  const list = await rows(
    db
      .from("organizations")
      .select("id,org_name,currency_code")
      .eq("id", ORG1_ID)
      .limit(1),
  );

  return {
    count: list.length,
    data: list.map((org) => ({
      id: org.id,
      name: org.org_name || "P Retail Co. - Electronics",
      org_name: org.org_name || "P Retail Co. - Electronics",
      currency_code: org.currency_code || "PHP",
      connected: true,
    })),
  };
}

async function staff(db, query) {
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 10)));
  const raw = await allRows(() =>
    db.from("staff").select("*").eq("organization_id", ORG1_ID),
  );

  let list = raw.map((person) => {
    const firstLast = [person.first_name, person.last_name]
      .filter(Boolean)
      .join(" ")
      .trim();
    const fullName = String(
      person.full_name || firstLast || person.name || "",
    ).trim();
    const status = String(
      person.status || (person.is_active === false ? "inactive" : "active"),
    ).toLowerCase();
    const isActive =
      typeof person.is_active === "boolean"
        ? person.is_active
        : status === "active";

    return {
      id: person.id,
      staff_code: person.staff_code || person.employee_code || "",
      full_name: fullName || "Unnamed staff member",
      email: person.email || "",
      phone: person.phone || "",
      role: person.role || "staff",
      status,
      is_active: isActive,
      last_login_at: person.last_login_at || null,
      created_at: person.created_at || null,
      organization_id: ORG1_ID,
      organization_name: "P Retail Co. - Electronics",
    };
  });

  const summary = {
    total: list.length,
    active: list.filter((person) => person.is_active).length,
    inactive: list.filter((person) => !person.is_active).length,
    managers: list.filter((person) => /manager/i.test(person.role)).length,
    staff: list.filter((person) => !/manager/i.test(person.role)).length,
    roles: [
      ...new Set(list.map((person) => person.role).filter(Boolean)),
    ].sort(),
  };

  const search = safeSearch(query.search).toLowerCase();
  if (search) {
    list = list.filter((person) =>
      `${person.staff_code} ${person.full_name} ${person.email} ${person.phone}`
        .toLowerCase()
        .includes(search),
    );
  }

  if (query.role && query.role !== "all") {
    list = list.filter((person) => person.role === query.role);
  }
  if (query.status && query.status !== "all") {
    list = list.filter((person) =>
      query.status === "active" ? person.is_active : !person.is_active,
    );
  }

  list.sort((a, b) => a.full_name.localeCompare(b.full_name));

  return {
    count: list.length,
    summary,
    data: list.slice((page - 1) * limit, page * limit),
  };
}

async function dashboardTransactions(db, query) {
  const buildQuery = () => {
    let q = db
      .from("sales_transactions")
      .select("id,transaction_no,transaction_date,total_amount,status")
      .eq("organization_id", ORG1_ID);

    if (query.from) q = q.gte("transaction_date", `${query.from}T00:00:00+08:00`);
    // Use the next day's midnight as an exclusive upper bound so the complete
    // selected end date is included, including fractional-second timestamps.
    if (query.to) {
      const endExclusive = nextDayStartIso(query.to);
      if (endExclusive) q = q.lt("transaction_date", endExclusive);
    }

    return q.order("transaction_date", { ascending: false });
  };

  // A dated chart query is paginated by companyOrgApi. Return the real total
  // count with each page instead of truncating it to the first 100 rows.
  if (query.from || query.to || query.page) {
    const list = await allRows(buildQuery);
    const page = Math.max(1, Number(query.page || 1));
    const limit = Math.min(5000, Math.max(1, Number(query.limit || list.length || 1)));
    return { count: list.length, data: list.slice((page - 1) * limit, page * limit) };
  }

  // For the unfiltered recent-activity widget, fetching only the requested
  // newest rows is sufficient and avoids downloading the entire history.
  const limit = query.limit ? Math.min(100, Math.max(1, Number(query.limit))) : null;
  const list = limit ? await rows(buildQuery().limit(limit)) : await allRows(buildQuery);
  return { count: list.length, data: list };
}

async function count(query) {
  const { count: total, error } = await query;
  if (error) throw new Error(error.message);
  return total ?? 0;
}

async function overview(db) {
  // Only inventory and purchase rows are really needed as rows (unit sums by stock status).
  // Sales lines and staff are just counted in the database instead of downloading every row.
  const [
    organization,
    summaryRows,
    salesLines,
    inventoryRows,
    purchases,
    topProducts,
    staffCount,
  ] = await Promise.all([
    rows(
      db
        .from("organizations")
        .select("id,org_name,currency_code")
        .eq("id", ORG1_ID)
        .limit(1),
    ),
    rows(
      db
        .from("v_dashboard_summary")
        .select(
          "organization_id,total_revenue,completed_orders,units_sold,gross_profit,product_count,customer_count,inventory_units,inventory_value,low_stock_count,purchase_spend",
        )
        .eq("organization_id", ORG1_ID)
        .limit(1),
    ),
    count(
      db
        .from("fact_sales")
        .select("transaction_id", { count: "exact", head: true })
        .eq("organization_id", ORG1_ID),
    ),
    allRows(() =>
      db
        .from("inventory")
        .select("product_id,current_stock,threshold")
        .eq("organization_id", ORG1_ID),
    ),
    allRows(() =>
      db
        .from("fact_purchases")
        .select("qty_ordered,qty_received,line_total")
        .eq("organization_id", ORG1_ID),
    ),
    rows(
      db
        .from("v_top_products")
        .select("product_id,sku,product_name,units_sold,revenue")
        .eq("organization_id", ORG1_ID)
        .order("revenue", { ascending: false })
        .limit(5),
    ),
    count(
      db
        .from("staff")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", ORG1_ID),
    ),
  ]);

  const summary = summaryRows[0];
  if (!summary) {
    throw new Error("No Organization 1 dashboard summary was returned.");
  }

  const sum = (list, field) => list.reduce((n, r) => n + number(r[field]), 0);
  // The summary view normally has these; only fall back to scanning sales rows if it does not.
  const needsSalesRows =
    summary.total_revenue == null ||
    summary.gross_profit == null ||
    summary.completed_orders == null;
  const sales = needsSalesRows
    ? await allRows(() =>
        db
          .from("fact_sales")
          .select("transaction_id,quantity,sales_amount,profit")
          .eq("organization_id", ORG1_ID),
      )
    : [];
  const healthyUnits = inventoryRows
    .filter((r) => number(r.current_stock) > number(r.threshold))
    .reduce((n, r) => n + number(r.current_stock), 0);
  const lowStockUnits = inventoryRows
    .filter(
      (r) =>
        number(r.current_stock) > 0 &&
        number(r.current_stock) <= number(r.threshold),
    )
    .reduce((n, r) => n + number(r.current_stock), 0);
  const outOfStockProducts = new Set(
    inventoryRows
      .filter((r) => number(r.current_stock) <= 0)
      .map((r) => r.product_id),
  ).size;

  return {
    organizationId: ORG1_ID,
    organizationName: organization[0]?.org_name || "P Retail Co. - Electronics",
    currency: organization[0]?.currency_code || "PHP",
    salesAmount: number(summary.total_revenue ?? sum(sales, "sales_amount")),
    grossProfit: number(summary.gross_profit ?? sum(sales, "profit")),
    transactionCount: number(
      summary.completed_orders ??
        new Set(sales.map((r) => r.transaction_id)).size,
    ),
    salesLines,
    productsCount: number(summary.product_count),
    customersCount: number(summary.customer_count),
    staffCount,
    inventoryUnits: number(
      summary.inventory_units ?? sum(inventoryRows, "current_stock"),
    ),
    healthyUnits,
    lowStockUnits,
    inventoryValue: number(summary.inventory_value),
    inventoryValueBasis: 'cost_price',
    lowStock: number(summary.low_stock_count),
    outOfStock: outOfStockProducts,
    purchaseAmount: number(
      summary.purchase_spend ?? sum(purchases, "line_total"),
    ),
    unitsOrdered: sum(purchases, "qty_ordered"),
    unitsReceived: sum(purchases, "qty_received"),
    topProducts: topProducts.map((p) => ({
      product_key: p.product_id,
      product_name: p.product_name || p.sku || "Unnamed product",
      units: number(p.units_sold),
      revenue: number(p.revenue),
    })),
  };
}


function dashboardDateKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value || '').slice(0, 10);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const part = (type) => parts.find((item) => item.type === type)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function dashboardMonthKey(value) {
  return dashboardDateKey(value).slice(0, 7);
}

function summarizeDashboardTransactions(transactions, from, to) {
  const inPeriod = transactions.filter((row) => {
    const key = dashboardDateKey(row.transaction_date);
    return (!from || key >= from) && (!to || key <= to);
  });
  const total = (rowsList) => rowsList.reduce((sum, row) => sum + number(row.total_amount), 0);
  const completed = inPeriod.filter((row) => String(row.status || '').toLowerCase() === 'completed');
  const pending = inPeriod.filter((row) => String(row.status || '').toLowerCase() === 'pending');
  const refunded = inPeriod.filter((row) => ['refunded', 'cancelled'].includes(String(row.status || '').toLowerCase()));
  return {
    total_count: inPeriod.length,
    total_amount: total(inPeriod),
    completed_count: completed.length,
    completed_amount: total(completed),
    pending_count: pending.length,
    pending_amount: total(pending),
    refunded_count: refunded.length,
    refunded_amount: total(refunded),
  };
}

async function dashboardSource(db, query) {
  const overviewData = await overview(db);
  const dateBounds = [query.historyFrom, query.from, query.previousFrom].filter(Boolean).sort();
  const startDate = dateBounds[0] || query.historyFrom;
  const endDate = [query.today, query.to, query.previousTo].filter(Boolean).sort().at(-1) || query.today;
  const build = () => {
    let q = db.from('sales_transactions')
      .select('id,transaction_no,transaction_date,total_amount,status')
      .eq('organization_id', ORG1_ID)
      .order('transaction_date', { ascending: false });
    if (startDate) q = q.gte('transaction_date', `${startDate}T00:00:00+08:00`);
    if (endDate) {
      const endExclusive = nextDayStartIso(endDate);
      if (endExclusive) q = q.lt('transaction_date', endExclusive);
    }
    return q;
  };
  const transactions = await allRows(build);
  const monthlyWindow = transactions.filter((row) => {
    const key = dashboardDateKey(row.transaction_date);
    return (!query.historyFrom || key >= query.historyFrom) && (!query.today || key <= query.today);
  });
  const monthlyTotals = new Map();
  const statusCounts = { completed: 0, pending: 0, cancelled: 0, refunded: 0 };
  const hourlyCounts = new Array(24).fill(0);
  for (const row of monthlyWindow) {
    const status = String(row.status || '').trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(statusCounts, status)) statusCounts[status] += 1;
    if (status === 'completed') {
      const month = dashboardMonthKey(row.transaction_date);
      if (month) monthlyTotals.set(month, (monthlyTotals.get(month) || 0) + number(row.total_amount));
    }
    if (dashboardDateKey(row.transaction_date) === query.today) {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(row.transaction_date));
      const hour = Number(parts.find((item) => item.type === 'hour')?.value);
      if (Number.isInteger(hour) && hour >= 0 && hour < 24) hourlyCounts[hour] += 1;
    }
  }
  const monthlyRows = Array.from({ length: Math.max(1, Math.min(120, Number(query.monthlyMonths || 60))) }, (_, index) => {
    const date = new Date(`${query.today}T12:00:00+08:00`);
    date.setMonth(date.getMonth() - (Math.max(1, Math.min(120, Number(query.monthlyMonths || 60))) - 1 - index));
    const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    return { month: `${month}-01`, net_sales: monthlyTotals.get(month) || 0 };
  });
  const period = summarizeDashboardTransactions(transactions, query.from, query.to);
  const previousPeriod = query.previousFrom && query.previousTo
    ? summarizeDashboardTransactions(transactions, query.previousFrom, query.previousTo)
    : null;
  const recentTransactions = transactions.slice(0, 5).map((row) => ({
    id: row.id,
    transaction_no: row.transaction_no,
    txn_code: row.transaction_no,
    transaction_date: row.transaction_date,
    occurred_at: row.transaction_date,
    total: number(row.total_amount),
    total_amount: number(row.total_amount),
    status: String(row.status || '').toLowerCase(),
    organization_id: ORG1_ID,
    organization_name: overviewData.organizationName,
  }));
  return {
    organization: {
      id: ORG1_ID,
      name: overviewData.organizationName,
      org_name: overviewData.organizationName,
      currency_code: overviewData.currency,
      connected: true,
      source: 'organization_1',
    },
    overview: overviewData,
    period,
    previousPeriod,
    monthlyRows,
    statusCounts,
    todayHourly: hourlyCounts.map((txn_count, hour) => ({ hour, txn_count })),
    todayCount: hourlyCounts.reduce((sum, count) => sum + count, 0),
    recentTransactions,
    performance: {
      organization_id: ORG1_ID,
      organization_name: overviewData.organizationName,
      product_count: Number(overviewData.productsCount || 0),
      inventory_units: Number(overviewData.inventoryUnits || 0),
      net_sales: Number(period.completed_amount || 0),
      txn_count: Number(period.completed_count || 0),
    },
  };
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return send(res, 405, { error: "Method not allowed" });
  }

  let main;
  let org1;

  try {
    ({ main, org1 } = clients());

    if (!(await authorize(req, main))) {
      return send(res, 403, { error: "Super Admin access is required." });
    }

    const resource = req.query.resource;
    const q = req.query;
    let result;

    switch (resource) {
      case "products":
        result = await products(org1, q);
        break;
      case "inventory":
        result = await inventory(org1, q);
        break;
      case "transactions":
        result = await transactions(org1, q);
        break;
      case "dashboard":
        result = await cached(`org1:dashboard:${JSON.stringify(q)}`, 60_000, () => dashboardSource(org1, q));
        break;
      case "dashboard-transactions":
        result = await dashboardTransactions(org1, q);
        break;
      case "customers":
        result = await customers(org1, q);
        break;
      case "suppliers":
        result = await suppliers(org1, q);
        break;
      case "reports":
      case "summary":
        result = await reports(org1, q);
        break;
      case "organizations":
        result = await organizations(org1);
        break;
      case "staff":
        result = await staff(org1, q);
        break;
      case "categories":
        result = await rows(
          org1
            .from("dim_category")
            .select("category_name")
            .eq("organization_id", ORG1_ID)
            .order("category_name"),
        );
        break;
      case "overview":
        result = await overview(org1);
        break;
      case "transaction-kpis": {
        let tq = org1
          .from("sales_transactions")
          .select("id,total_amount,status,transaction_date")
          .eq("organization_id", ORG1_ID);

        if (q.from) tq = tq.gte("transaction_date", `${q.from}T00:00:00+08:00`);
        if (q.to) {
          const endExclusive = nextDayStartIso(q.to);
          if (endExclusive) tq = tq.lt("transaction_date", endExclusive);
        }

        const tx = await allRows(() => tq);

        const sumStatus = (status) =>
          tx
            .filter((t) => t.status === status)
            .reduce((n, t) => n + number(t.total_amount), 0);

        result = {
          total_count: tx.length,
          total_amount: tx.reduce((n, t) => n + number(t.total_amount), 0),
          completed_count: tx.filter((t) => t.status === "completed").length,
          completed_amount: sumStatus("completed"),
          pending_count: tx.filter((t) => t.status === "pending").length,
          pending_amount: sumStatus("pending"),
          refunded_count: tx.filter((t) =>
            ["refunded", "cancelled"].includes(t.status),
          ).length,
          refunded_amount: tx
            .filter((t) => ["refunded", "cancelled"].includes(t.status))
            .reduce((n, t) => n + number(t.total_amount), 0),
        };
        break;
      }
      case "customer-kpis": {
        const cs = await allRows(() =>
          org1
            .from("customers")
            .select("id,status,created_at")
            .eq("organization_id", ORG1_ID),
        );

        const cutoff = Date.now() - 30 * 86400000;

        const activeIds = await allRows(() =>
          org1
            .from("sales_transactions")
            .select("customer_id,total_amount,status,transaction_date")
            .eq("organization_id", ORG1_ID)
            .gte("transaction_date", new Date(cutoff).toISOString()),
        );

        const allTx = await allRows(() =>
          org1
            .from("sales_transactions")
            .select("customer_id,total_amount,status")
            .eq("organization_id", ORG1_ID),
        );

        const spend = allTx
          .filter((t) => t.status === "completed")
          .reduce((n, t) => n + number(t.total_amount), 0);

        result = {
          total: cs.length,
          new_30d: cs.filter((c) => new Date(c.created_at).getTime() >= cutoff)
            .length,
          active_30d: new Set(
            activeIds.map((t) => t.customer_id).filter(Boolean),
          ).size,
          avg_lifetime: cs.length ? spend / cs.length : 0,
          vip: cs.filter((c) => c.status === "vip").length,
        };
        break;
      }
      default:
        return send(res, 404, { error: "Unknown Organization 1 resource." });
    }

    res.setHeader("Cache-Control", "private, no-store");
    return send(res, 200, result);
  } catch (error) {
    console.error("Organization 1 API error:", error);
    return send(res, 500, {
      error: error?.message || "Unable to retrieve Organization 1 data.",
    });
  }
}
