import { createClient } from "@supabase/supabase-js";
import {
  allRowsParallel,
  cached,
  cachedAuthorize,
} from "../_lib/serverCache.js";

// Organization 2 is the independently hosted P Retail Clothing operational database.
// The organization is resolved by its exact identity, while the central Super Admin
// database supplies the canonical organization UUID used by the portal.
const CLOTHING_ORG_NAME = "P Retail Clothing";
const CENTRAL_SHORT_CODE = "CL";
const PAGE_SIZE = 1000;
const clientOptions = {
  auth: { persistSession: false, autoRefreshToken: false },
};
const number = (value) => Number(value ?? 0);
const withoutRemoteOrg = (row) => {
  const { org_id: _remoteOrgId, ...safe } = row || {};
  return safe;
};
const text = (value) => String(value ?? "").trim();
const safeSearch = (value) =>
  text(value)
    .replace(/[%,()*\\]/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 100);

function dateKeyInManila(value) {
  const raw = String(value ?? "");
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  const date = new Date(hasZone ? raw : `${raw}+08:00`);
  if (Number.isNaN(date.getTime())) return raw.slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type) => parts.find((item) => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
const send = (res, status, body) => res.status(status).json(body);

// Created once per warm instance instead of on every request.
let sharedClients;
function clients() {
  if (sharedClients) return sharedClients;
  const mainUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const mainKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const clothingUrl = process.env.ORG2_SUPABASE_URL;
  const clothingKey = process.env.ORG2_SUPABASE_SERVICE_ROLE_KEY;
  if (!mainUrl || !mainKey || !clothingUrl || !clothingKey) {
    throw new Error(
      "Clothing data connection is not configured. Add ORG2_SUPABASE_URL and ORG2_SUPABASE_SERVICE_ROLE_KEY to the Super Admin server environment.",
    );
  }
  sharedClients = {
    main: createClient(mainUrl, mainKey, clientOptions),
    clothing: createClient(clothingUrl, clothingKey, clientOptions),
  };
  return sharedClients;
}

// Short-lived server caches. The dashboard asks for several resources at once and they all derive from
// the same catalog + transaction data, so that data is built once and shared instead of once per request.
const AUTH_TTL_MS = 60 * 1000;
const SCOPE_TTL_MS = 5 * 60 * 1000;
const DATA_TTL_MS = 60 * 1000;

async function authorize(req, main) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  return cachedAuthorize(token, AUTH_TTL_MS, () =>
    verifySuperAdmin(token, main),
  );
}

async function verifySuperAdmin(token, main) {
  if (!token) return false;
  const {
    data: { user },
    error,
  } = await main.auth.getUser(token);
  if (error || !user) return false;
  const [profileResult, roleResult] = await Promise.all([
    main
      .from("profiles")
      .select("id,is_active")
      .eq("id", user.id)
      .maybeSingle(),
    main.from("user_roles").select("role").eq("user_id", user.id).maybeSingle(),
  ]);
  return (
    !profileResult.error &&
    !roleResult.error &&
    profileResult.data?.is_active === true &&
    roleResult.data?.role === "super_admin"
  );
}

async function rows(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data || [];
}

// Pages are requested in parallel waves instead of strictly one after another.
async function allRows(makeQuery, pageSize = PAGE_SIZE) {
  return allRowsParallel(
    (start, end) => rows(makeQuery().range(start, end)),
    pageSize,
  );
}

async function allByChunks(ids, makeQuery, chunkSize = 100, concurrency = 6) {
  const uniqueIds = [...new Set((ids || []).filter(Boolean))];
  const chunks = [];
  for (let start = 0; start < uniqueIds.length; start += chunkSize)
    chunks.push(uniqueIds.slice(start, start + chunkSize));
  // Chunks are independent, so they run in small concurrent groups rather than one at a time.
  const output = [];
  for (let start = 0; start < chunks.length; start += concurrency) {
    const results = await Promise.all(
      chunks
        .slice(start, start + concurrency)
        .map((chunk) => allRows(() => makeQuery(chunk))),
    );
    for (const list of results) output.push(...list);
  }
  return output;
}

function resolveScope(main, clothing) {
  return cached("org2:scope", SCOPE_TTL_MS, () => loadScope(main, clothing));
}

async function loadScope(main, clothing) {
  const [centralRows, remoteOrg] = await Promise.all([
    rows(
      main
        .from("organizations")
        .select("id,short_code,name,description,is_active")
        .eq("short_code", CENTRAL_SHORT_CODE)
        .limit(1),
    ),
    clothing
      .from("organizations")
      .select("org_id,org_name,org_type,status")
      .ilike("org_name", CLOTHING_ORG_NAME)
      .maybeSingle(),
  ]);
  if (remoteOrg.error)
    throw new Error(
      `Unable to resolve P Retail Clothing organization: ${remoteOrg.error.message}`,
    );
  const central = centralRows[0];
  if (!central)
    throw new Error(
      "The Clothing organization (short code CL) is missing from the Super Admin organization directory.",
    );
  if (central.is_active === false)
    throw new Error(
      "The Clothing organization is inactive in the Super Admin directory.",
    );
  if (!remoteOrg.data)
    throw new Error(
      `No organization named "${CLOTHING_ORG_NAME}" was found in the connected Clothing database.`,
    );
  if (
    remoteOrg.data.status &&
    String(remoteOrg.data.status).toLowerCase() !== "active"
  ) {
    throw new Error(
      "The P Retail Clothing operational organization is not active.",
    );
  }
  return {
    centralId: central.id,
    centralName: central.name || "Clothing",
    remoteId: remoteOrg.data.org_id,
    remoteName: remoteOrg.data.org_name || CLOTHING_ORG_NAME,
    currency: "PHP",
  };
}

function paginate(list, query, maxLimit = 100) {
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(maxLimit, Math.max(1, Number(query.limit || 10)));
  return {
    count: list.length,
    data: list.slice((page - 1) * limit, page * limit),
  };
}

function catalog(db, scope) {
  return cached(`org2:${scope.remoteId}:catalog`, DATA_TTL_MS, () =>
    buildCatalog(db, scope),
  );
}

async function buildCatalog(db, scope) {
  const [products, categories, suppliers] = await Promise.all([
    allRows(() =>
      db
        .from("products")
        .select("*")
        .eq("org_id", scope.remoteId)
        .order("created_at", { ascending: false }),
    ),
    allRows(() =>
      db.from("categories").select("*").eq("org_id", scope.remoteId),
    ),
    allRows(() =>
      db.from("suppliers").select("*").eq("org_id", scope.remoteId),
    ),
  ]);
  const productIds = products.map((p) => p.product_id).filter(Boolean);
  const inventoryRows = await allByChunks(productIds, (ids) =>
    db.from("inventory").select("*").in("product_id", ids),
  );
  const categoryMap = new Map(categories.map((c) => [c.category_id, c]));
  const supplierMap = new Map(suppliers.map((s) => [s.supplier_id, s]));
  const stockMap = new Map();
  for (const item of inventoryRows) {
    const prior = stockMap.get(item.product_id) || {
      stock: 0,
      threshold: 0,
      updatedAt: null,
    };
    prior.stock += number(item.current_stock);
    prior.threshold = Math.max(
      prior.threshold,
      number(item.reorder_level ?? item.threshold),
    );
    if (
      !prior.updatedAt ||
      String(item.updated_at || item.last_updated_at || "") >
        String(prior.updatedAt)
    )
      prior.updatedAt = item.updated_at || item.last_updated_at || null;
    stockMap.set(item.product_id, prior);
  }
  const normalized = products.map((p) => {
    const stock = stockMap.get(p.product_id) || {
      stock: 0,
      threshold: number(p.reorder_level),
      updatedAt: p.updated_at || p.created_at,
    };
    const status = String(p.status || "active").toLowerCase();
    return {
      ...withoutRemoteOrg(p),
      id: p.product_id,
      product_code: p.sku,
      name: p.product_name,
      price: number(p.selling_price),
      cost_price: number(p.cost_price),
      organization_id: scope.centralId,
      organization_name: scope.centralName,
      category_name: categoryMap.get(p.category_id)?.category_name || null,
      supplier_name: supplierMap.get(p.supplier_id)?.supplier_name || null,
      stock_quantity: stock.stock,
      reorder_threshold: stock.threshold,
      stock_status:
        stock.stock <= 0
          ? "out_of_stock"
          : stock.stock <= stock.threshold
            ? "low_stock"
            : "in_stock",
      is_active: status === "active",
      last_movement_at: stock.updatedAt,
    };
  });
  return {
    products: normalized,
    categories,
    suppliers,
    inventoryRows,
    productRows: products,
  };
}

function transactionsData(db, scope, catalogData) {
  return cached(`org2:${scope.remoteId}:transactions`, DATA_TTL_MS, () =>
    buildTransactionsData(db, scope, catalogData),
  );
}

async function buildTransactionsData(db, scope, catalogData) {
  const txRows = await allRows(() =>
    db
      .from("transactions")
      .select("*")
      .eq("org_id", scope.remoteId)
      .order("txn_datetime", { ascending: false }),
  );
  const txnIds = txRows.map((t) => t.transaction_id).filter(Boolean);
  const customerIds = [
    ...new Set(txRows.map((t) => t.customer_id).filter(Boolean)),
  ];
  const [itemRows, paymentRows, customerRows, staffRows] = await Promise.all([
    allByChunks(txnIds, (ids) =>
      db.from("transaction_items").select("*").in("transaction_id", ids),
    ),
    allByChunks(txnIds, (ids) =>
      db.from("payments").select("*").in("transaction_id", ids),
    ),
    allByChunks(customerIds, (ids) =>
      db
        .from("customers")
        .select("customer_id,full_name,email,phone")
        .eq("org_id", scope.remoteId)
        .in("customer_id", ids),
    ),
    allRows(() =>
      db
        .from("user_staff")
        .select("user_id,full_name,email,roles(role_name)")
        .eq("org_id", scope.remoteId),
    ),
  ]);
  const productMap = new Map(
    catalogData.productRows.map((p) => [p.product_id, p]),
  );
  const customerMap = new Map(customerRows.map((c) => [c.customer_id, c]));
  const staffMap = new Map(staffRows.map((s) => [s.user_id, s]));
  const normalizedItems = itemRows.map((item) => ({
    ...item,
    id: item.txn_item_id,
    line_total: number(item.subtotal),
    product_name:
      productMap.get(item.product_id)?.product_name || "Unknown product",
    sku: productMap.get(item.product_id)?.sku || "",
  }));
  const list = txRows.map((t) => {
    const customer = customerMap.get(t.customer_id);
    const staff = staffMap.get(t.user_id);
    const items = normalizedItems.filter(
      (i) => i.transaction_id === t.transaction_id,
    );
    const payments = paymentRows.filter(
      (p) => p.transaction_id === t.transaction_id,
    );
    const payment = payments[0] || {};
    const transactionNo =
      t.reference_number ||
      `CL-${String(t.transaction_id || "")
        .slice(0, 8)
        .toUpperCase()}`;
    return {
      ...withoutRemoteOrg(t),
      status: String(t.status || "")
        .trim()
        .toLowerCase(),
      id: t.transaction_id,
      txn_code: transactionNo,
      transaction_no: transactionNo,
      transaction_date: t.txn_datetime,
      occurred_at: t.txn_datetime,
      organization_id: scope.centralId,
      organization_name: scope.centralName,
      customer_name: customer?.full_name || "Walk-in customer",
      customer_email: customer?.email || "",
      staff_name: staff?.full_name || "—",
      item_count: items.length,
      first_product: items[0]?.product_name || "—",
      total: number(t.total_amount),
      total_amount: number(t.total_amount),
      subtotal: number(t.subtotal),
      discount: number(t.discount),
      payment_method: payment.payment_method || "—",
      payment_status:
        payment.payment_status ||
        (String(t.status).toLowerCase() === "completed" ? "paid" : "pending"),
      payments,
      items,
    };
  });
  return {
    transactions: list,
    transactionItems: normalizedItems,
    payments: paymentRows,
    customers: customerRows,
    staff: staffRows,
  };
}

async function products(db, scope, query) {
  const data = await catalog(db, scope);
  let list = data.products;
  const search = safeSearch(query.search).toLowerCase();
  if (search)
    list = list.filter((p) =>
      `${p.name} ${p.sku} ${p.product_code}`.toLowerCase().includes(search),
    );
  if (query.category && query.category !== "all")
    list = list.filter(
      (p) =>
        p.category_name === query.category || p.category_id === query.category,
    );
  if (query.lifecycle === "active") list = list.filter((p) => p.is_active);
  if (query.lifecycle === "inactive") list = list.filter((p) => !p.is_active);
  const summary = {
    total: list.length,
    in_stock: list.filter((p) => p.stock_status === "in_stock").length,
    low_stock: list.filter((p) => p.stock_status === "low_stock").length,
    out_of_stock: list.filter((p) => p.stock_status === "out_of_stock").length,
  };
  if (query.stock && query.stock !== "all")
    list = list.filter((p) => p.stock_status === query.stock);
  const page = paginate(list, query, 100);
  return { ...page, summary };
}

async function inventory(db, scope, query) {
  const data = await catalog(db, scope);
  let list = data.products.filter((p) =>
    data.inventoryRows.some((i) => i.product_id === p.product_id),
  );
  const search = safeSearch(query.search).toLowerCase();
  if (search)
    list = list.filter((p) =>
      `${p.name} ${p.sku}`.toLowerCase().includes(search),
    );
  if (query.stock && query.stock !== "all")
    list = list.filter((p) => p.stock_status === query.stock);
  const page = paginate(list, query, 100);
  return {
    ...page,
    summary: {
      total: list.length,
      units: list.reduce((sum, p) => sum + p.stock_quantity, 0),
    },
  };
}

async function categories(db, scope) {
  const raw = await allRows(() =>
    db
      .from("categories")
      .select("*")
      .eq("org_id", scope.remoteId)
      .order("category_name"),
  );
  return raw.map((c) => ({
    ...withoutRemoteOrg(c),
    id: c.category_id,
    name: c.category_name,
    organization_id: scope.centralId,
    organization_name: scope.centralName,
  }));
}

async function staff(db, scope, query) {
  // phone is an optional column; if it has not been added to user_staff yet, fall back to the original columns.
  const staffColumns =
    "user_id,org_id,full_name,email,account_status,roles(role_name,permission_level)";
  let list;
  try {
    list = await allRows(() =>
      db
        .from("user_staff")
        .select(`${staffColumns},phone`)
        .eq("org_id", scope.remoteId),
    );
  } catch (error) {
    if (!/phone/i.test(error?.message || "")) throw error;
    list = await allRows(() =>
      db.from("user_staff").select(staffColumns).eq("org_id", scope.remoteId),
    );
  }
  list = list.map((s) => ({
    id: s.user_id,
    user_id: s.user_id,
    staff_code: "",
    full_name: s.full_name || "Unnamed staff member",
    email: s.email || "",
    phone: s.phone || "",
    role: s.roles?.role_name || "Staff",
    status: s.account_status || "inactive",
    is_active: String(s.account_status).toLowerCase() === "active",
    organization_id: scope.centralId,
    organization_name: scope.centralName,
    last_login_at: null,
  }));
  const search = safeSearch(query.search).toLowerCase();
  if (search)
    list = list.filter((s) =>
      `${s.full_name} ${s.email} ${s.role}`.toLowerCase().includes(search),
    );
  if (query.status && query.status !== "all")
    list = list.filter((s) =>
      query.status === "active" ? s.is_active : !s.is_active,
    );
  if (query.role && query.role !== "all")
    list = list.filter((s) => s.role === query.role);
  list.sort((a, b) => a.full_name.localeCompare(b.full_name));
  const summary = {
    total: list.length,
    active: list.filter((s) => s.is_active).length,
    inactive: list.filter((s) => !s.is_active).length,
    managers: list.filter((s) => /admin|manager/i.test(s.role)).length,
    staff: list.filter((s) => !/admin|manager/i.test(s.role)).length,
    roles: [...new Set(list.map((s) => s.role))].sort(),
  };
  return { ...paginate(list, query, 100), summary };
}

async function customers(db, scope, query, txList) {
  const raw = await allRows(() =>
    db
      .from("customers")
      .select("*")
      .eq("org_id", scope.remoteId)
      .order("registration_date", { ascending: false }),
  );
  const list = raw.map((c) => {
    const own = txList.filter((t) => t.customer_id === c.customer_id);
    const completed = own.filter(
      (t) => String(t.status).toLowerCase() === "completed",
    );
    const last = completed
      .slice()
      .sort((a, b) =>
        String(b.txn_datetime || "").localeCompare(
          String(a.txn_datetime || ""),
        ),
      )[0];
    const segment = String(c.segment || "regular").toLowerCase();
    return {
      ...withoutRemoteOrg(c),
      id: c.customer_id,
      customer_code: c.customer_id,
      full_name: c.full_name || "Unnamed customer",
      status: ["inactive", "disabled"].includes(
        String(c.status || "").toLowerCase(),
      )
        ? "inactive"
        : segment === "vip"
          ? "vip"
          : "active",
      purchases: completed.length,
      total_spent: completed.reduce(
        (sum, t) => sum + number(t.total_amount),
        0,
      ),
      last_txn_at: last?.txn_datetime || null,
      last_txn_total: number(last?.total_amount),
      created_at: c.registration_date || c.created_at || null,
      organization_id: scope.centralId,
      organization_name: scope.centralName,
      org_ids: [scope.centralId],
      org_names: [scope.centralName],
    };
  });
  const search = safeSearch(query.search).toLowerCase();
  let filtered = list.filter(
    (c) =>
      !search ||
      `${c.customer_code} ${c.full_name} ${c.email || ""} ${c.phone || ""}`
        .toLowerCase()
        .includes(search),
  );
  if (query.status && query.status !== "all")
    filtered = filtered.filter((c) => c.status === query.status);
  if (query.range && query.range !== "any") {
    const cutoff = Date.now() - Number(query.range) * 86400000;
    filtered = filtered.filter(
      (c) => c.last_txn_at && new Date(c.last_txn_at).getTime() >= cutoff,
    );
  }
  if (query.sort === "spend")
    filtered.sort((a, b) => b.total_spent - a.total_spent);
  else if (query.sort === "name")
    filtered.sort((a, b) => a.full_name.localeCompare(b.full_name));
  else
    filtered.sort((a, b) =>
      String(b.last_txn_at || "").localeCompare(String(a.last_txn_at || "")),
    );
  return paginate(filtered, query, 100);
}

async function suppliers(db, scope, query) {
  const [list, orders] = await Promise.all([
    allRows(() =>
      db
        .from("suppliers")
        .select("*")
        .eq("org_id", scope.remoteId)
        .order("supplier_name"),
    ),
    allRows(() =>
      db
        .from("purchase_orders")
        .select("purchase_id,supplier_id,status,total_cost")
        .eq("org_id", scope.remoteId),
    ),
  ]);
  let normalized = list.map((s) => {
    const own = orders.filter((o) => o.supplier_id === s.supplier_id);
    return {
      ...withoutRemoteOrg(s),
      id: s.supplier_id,
      supplier_code: s.supplier_id,
      organization_id: scope.centralId,
      organization_name: scope.centralName,
      purchase_order_count: own.length,
      purchase_amount: own
        .filter((o) => o.status !== "cancelled")
        .reduce((sum, o) => sum + number(o.total_cost), 0),
    };
  });
  const search = safeSearch(query.search).toLowerCase();
  if (search)
    normalized = normalized.filter((s) =>
      `${s.supplier_name} ${s.contact_person || ""} ${s.email || ""} ${s.phone || ""}`
        .toLowerCase()
        .includes(search),
    );
  return paginate(normalized, query, 100);
}

async function purchases(db, scope, query, catalogData) {
  const orders = await allRows(() =>
    db
      .from("purchase_orders")
      .select("*")
      .eq("org_id", scope.remoteId)
      .order("purchase_date", { ascending: false }),
  );
  const orderIds = orders.map((o) => o.purchase_id).filter(Boolean);
  const items = await allByChunks(orderIds, (ids) =>
    db.from("purchase_items").select("*").in("purchase_id", ids),
  );
  const suppliers = await allRows(() =>
    db
      .from("suppliers")
      .select("supplier_id,supplier_name")
      .eq("org_id", scope.remoteId),
  );
  const supplierMap = new Map(
    suppliers.map((s) => [s.supplier_id, s.supplier_name]),
  );
  const productMap = new Map(
    catalogData.productRows.map((p) => [p.product_id, p]),
  );
  let list = orders.map((o) => {
    const lines = items
      .filter((i) => i.purchase_id === o.purchase_id)
      .map((i) => ({
        ...i,
        product_name:
          productMap.get(i.product_id)?.product_name || "Unknown product",
        sku: productMap.get(i.product_id)?.sku || "",
      }));
    return {
      ...withoutRemoteOrg(o),
      id: o.purchase_id,
      purchase_order_id: o.purchase_id,
      purchase_order_no:
        o.reference_number ||
        `PO-${String(o.purchase_id).slice(0, 8).toUpperCase()}`,
      supplier_name: supplierMap.get(o.supplier_id) || "Unknown supplier",
      total_amount: number(o.total_cost),
      organization_id: scope.centralId,
      organization_name: scope.centralName,
      items: lines,
    };
  });
  const search = safeSearch(query.search).toLowerCase();
  if (search)
    list = list.filter((p) =>
      `${p.purchase_order_no} ${p.supplier_name}`
        .toLowerCase()
        .includes(search),
    );
  if (query.status && query.status !== "all")
    list = list.filter(
      (p) =>
        String(p.status).toLowerCase() === String(query.status).toLowerCase(),
    );
  return paginate(list, query, 100);
}

async function activity(db, scope) {
  const [staffRows, productRows] = await Promise.all([
    allRows(() =>
      db
        .from("user_staff")
        .select("user_id,full_name,email")
        .eq("org_id", scope.remoteId),
    ),
    allRows(() =>
      db.from("products").select("product_id").eq("org_id", scope.remoteId),
    ),
  ]);
  const userIds = staffRows.map((s) => s.user_id).filter(Boolean);
  const productIds = productRows.map((p) => p.product_id).filter(Boolean);
  const [auditRows, adjustmentRows, txRows] = await Promise.all([
    allByChunks(userIds, (ids) =>
      db
        .from("audit_logs")
        .select("*")
        .in("user_id", ids)
        .order("created_at", { ascending: false }),
    ),
    allByChunks(productIds, (ids) =>
      db
        .from("stock_adjustments")
        .select("*")
        .in("product_id", ids)
        .order("adjustment_date", { ascending: false }),
    ),
    allRows(() =>
      db
        .from("transactions")
        .select("transaction_id,txn_datetime,status,total_amount")
        .eq("org_id", scope.remoteId)
        .order("txn_datetime", { ascending: false }),
    ),
  ]);
  const userMap = new Map(
    staffRows.map((s) => [s.user_id, s.full_name || s.email || "Staff"]),
  );
  const adjustments = adjustmentRows
    .slice(0, 500)
    .map((a) => ({
      id: `stock-${a.adjustment_id}`,
      action: a.adjustment_type || "Stock adjustment",
      module: "Inventory",
      entity_id: a.product_id,
      actor_name: userMap.get(a.user_id) || "Staff",
      created_at: a.adjustment_date,
      details: {
        quantity: a.quantity,
        reason: a.reason,
        reference: a.reference,
        notes: a.notes,
      },
      organization_id: scope.centralId,
    }));
  const audits = auditRows.map((a) => ({
    ...withoutRemoteOrg(a),
    id: a.log_id,
    actor_name: userMap.get(a.user_id) || "Staff",
    organization_id: scope.centralId,
  }));
  const sales = txRows.map((t) => ({
    id: `sale-${t.transaction_id}`,
    action: `Sale ${t.status}`,
    module: "Sales",
    entity_id: t.transaction_id,
    actor_name: "Customer / Staff",
    created_at: t.txn_datetime,
    details: { total_amount: t.total_amount },
    organization_id: scope.centralId,
  }));
  return [...audits, ...adjustments, ...sales].sort((a, b) =>
    String(b.created_at || "").localeCompare(String(a.created_at || "")),
  );
}

function purchaseOrdersFor(db, scope) {
  return cached(`org2:${scope.remoteId}:purchase_orders`, DATA_TTL_MS, () =>
    allRows(() =>
      db.from("purchase_orders").select("*").eq("org_id", scope.remoteId),
    ),
  );
}

function customersFor(db, scope) {
  return cached(`org2:${scope.remoteId}:customers`, DATA_TTL_MS, () =>
    allRows(() =>
      db.from("customers").select("*").eq("org_id", scope.remoteId),
    ),
  );
}

function reportFor(db, scope, catalogData, txData) {
  return cached(`org2:${scope.remoteId}:report`, DATA_TTL_MS, async () =>
    buildReport(
      db,
      scope,
      catalogData,
      txData,
      await purchaseOrdersFor(db, scope),
    ),
  );
}

async function buildReport(db, scope, catalogData, txData, purchaseRows) {
  const tx = txData.transactions;
  const completed = tx.filter(
    (t) => String(t.status).toLowerCase() === "completed",
  );
  const items = txData.transactionItems.filter((i) =>
    completed.some((t) => t.transaction_id === i.transaction_id),
  );
  const productMap = new Map(
    catalogData.productRows.map((p) => [p.product_id, p]),
  );
  const units = items.reduce((sum, i) => sum + number(i.quantity), 0);
  const revenue = completed.reduce((sum, t) => sum + number(t.total_amount), 0);
  // Historical cost snapshots are not stored by the Clothing schema. This is explicitly an estimate using current cost_price.
  const estimatedCost = items.reduce(
    (sum, i) =>
      sum +
      number(i.quantity) * number(productMap.get(i.product_id)?.cost_price),
    0,
  );
  const inventoryUnits = catalogData.inventoryRows.reduce(
    (sum, i) => sum + number(i.current_stock),
    0,
  );
  const inventoryValue = catalogData.inventoryRows.reduce(
    (sum, i) =>
      sum +
      number(i.current_stock) *
        number(productMap.get(i.product_id)?.cost_price),
    0,
  );
  const lowStock = catalogData.products.filter(
    (p) => p.stock_quantity > 0 && p.stock_quantity <= p.reorder_threshold,
  ).length;
  const outOfStock = catalogData.products.filter(
    (p) => p.stock_quantity <= 0,
  ).length;
  const purchaseIds = purchaseRows.map((o) => o.purchase_id).filter(Boolean);
  const purchaseItems = await allByChunks(purchaseIds, (ids) =>
    db
      .from("purchase_items")
      .select("purchase_id,quantity")
      .in("purchase_id", ids),
  );
  const unitsByPurchase = new Map();
  for (const item of purchaseItems)
    unitsByPurchase.set(
      item.purchase_id,
      (unitsByPurchase.get(item.purchase_id) || 0) + number(item.quantity),
    );
  const purchaseList = purchaseRows;
  const purchasedItems = purchaseList
    .filter((o) => String(o.status).toLowerCase() !== "cancelled")
    .reduce((sum, o) => sum + number(o.total_cost), 0);
  const orderedUnits = purchaseList
    .filter((o) => String(o.status).toLowerCase() !== "cancelled")
    .reduce((sum, o) => sum + number(unitsByPurchase.get(o.purchase_id)), 0);
  const receivedUnits = purchaseList
    .filter((o) => String(o.status).toLowerCase() === "received")
    .reduce((sum, o) => sum + number(unitsByPurchase.get(o.purchase_id)), 0);
  const topMap = new Map();
  for (const item of items) {
    const p = productMap.get(item.product_id) || {};
    const key = item.product_id;
    const prior = topMap.get(key) || {
      product_key: key,
      product_name: p.product_name || p.sku || "Unknown product",
      units: 0,
      revenue: 0,
    };
    prior.units += number(item.quantity);
    prior.revenue += number(item.subtotal);
    topMap.set(key, prior);
  }
  const topProducts = [...topMap.values()]
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);
  return {
    organization_id: scope.centralId,
    products_count: catalogData.products.length,
    sales: {
      amount: revenue,
      cost: estimatedCost,
      profit: revenue - estimatedCost,
      profit_is_estimate: true,
      transactions: completed.length,
      units,
    },
    inventory: {
      units: inventoryUnits,
      value: inventoryValue,
      healthy_units: catalogData.products
        .filter((p) => p.stock_quantity > p.reorder_threshold)
        .reduce((sum, p) => sum + p.stock_quantity, 0),
      low_stock_units: catalogData.products
        .filter(
          (p) =>
            p.stock_quantity > 0 && p.stock_quantity <= p.reorder_threshold,
        )
        .reduce((sum, p) => sum + p.stock_quantity, 0),
      low_stock: lowStock,
      out_of_stock: outOfStock,
    },
    purchases: {
      amount: purchasedItems,
      ordered: orderedUnits,
      received: receivedUnits,
      quantity_basis: "countable_units",
    },
    topProducts,
  };
}

async function overview(
  db,
  scope,
  catalogData,
  txData,
  staffRows,
  customerRows,
  purchaseRows,
  report,
) {
  const completed = txData.transactions.filter(
    (t) => String(t.status).toLowerCase() === "completed",
  );
  return {
    organizationId: scope.centralId,
    organizationName: scope.centralName,
    currency: scope.currency,
    salesAmount: report.sales.amount,
    grossProfit: report.sales.profit,
    grossProfitIsEstimate: true,
    transactionCount: completed.length,
    salesLines: txData.transactionItems.length,
    productsCount: catalogData.products.length,
    customersCount: customerRows.length,
    staffCount: staffRows.count,
    inventoryUnits: report.inventory.units,
    healthyUnits: report.inventory.healthy_units,
    lowStockUnits: report.inventory.low_stock_units,
    inventoryValue: report.inventory.value,
    inventoryValueBasis: "cost_price",
    lowStock: report.inventory.low_stock,
    outOfStock: report.inventory.out_of_stock,
    purchaseAmount: report.purchases.amount,
    unitsOrdered: report.purchases.ordered,
    unitsReceived: report.purchases.received,
    purchaseQuantityBasis: "countable_units",
    topProducts: report.topProducts,
  };
}

function nextDayStartIso(value) {
  const date = new Date(`${value}T00:00:00+08:00`);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString();
}

function dashboardKpis(transactions, from, to) {
  const selected = transactions.filter((row) => {
    const date = dateKeyInManila(row.txn_datetime);
    return (!from || date >= from) && (!to || date <= to);
  });
  const sum = (list) =>
    list.reduce((total, row) => total + number(row.total_amount), 0);
  const completed = selected.filter(
    (row) => String(row.status || "").toLowerCase() === "completed",
  );
  const pending = selected.filter(
    (row) => String(row.status || "").toLowerCase() === "pending",
  );
  const refunded = selected.filter((row) =>
    ["refunded", "cancelled"].includes(String(row.status || "").toLowerCase()),
  );
  return {
    total_count: selected.length,
    total_amount: sum(selected),
    completed_count: completed.length,
    completed_amount: sum(completed),
    pending_count: pending.length,
    pending_amount: sum(pending),
    refunded_count: refunded.length,
    refunded_amount: sum(refunded),
  };
}

async function dashboardSource(db, scope, query) {
  const dateBounds = [query.historyFrom, query.from, query.previousFrom]
    .filter(Boolean)
    .sort();
  const startDate = dateBounds[0] || query.historyFrom;
  const endDate =
    [query.today, query.to, query.previousTo].filter(Boolean).sort().at(-1) ||
    query.today;
  const transactionQuery = () => {
    let q = db
      .from("transactions")
      .select("transaction_id,txn_datetime,total_amount,status,customer_id")
      .eq("org_id", scope.remoteId)
      .order("txn_datetime", { ascending: false });
    if (startDate) q = q.gte("txn_datetime", `${startDate}T00:00:00+08:00`);
    if (endDate) {
      const upper = nextDayStartIso(endDate);
      if (upper) q = q.lt("txn_datetime", upper);
    }
    return q;
  };
  const [catalogData, txRows, customersResult, staffResult, purchaseRows] =
    await Promise.all([
      catalog(db, scope),
      allRows(transactionQuery),
      db
        .from("customers")
        .select("customer_id", { count: "exact", head: true })
        .eq("org_id", scope.remoteId),
      db
        .from("user_staff")
        .select("user_id", { count: "exact", head: true })
        .eq("org_id", scope.remoteId),
      purchaseOrdersFor(db, scope),
    ]);
  if (customersResult.error) throw new Error(customersResult.error.message);
  if (staffResult.error) throw new Error(staffResult.error.message);

  const completed = txRows.filter(
    (row) => String(row.status || "").toLowerCase() === "completed",
  );
  const completedIds = completed
    .map((row) => row.transaction_id)
    .filter(Boolean);
  const [salesItems, purchaseItems] = await Promise.all([
    allByChunks(
      completedIds,
      (ids) =>
        db
          .from("transaction_items")
          .select("transaction_id,product_id,quantity,subtotal")
          .in("transaction_id", ids),
      100,
      6,
    ),
    allByChunks(
      purchaseRows.map((row) => row.purchase_id),
      (ids) =>
        db
          .from("purchase_items")
          .select("purchase_id,quantity")
          .in("purchase_id", ids),
      100,
      6,
    ),
  ]);
  const productMap = new Map(
    catalogData.productRows.map((product) => [product.product_id, product]),
  );
  const productSales = new Map();
  for (const item of salesItems) {
    const product = productMap.get(item.product_id) || {};
    const key = item.product_id || product.product_name || "unknown";
    const prior = productSales.get(key) || {
      product_key: key,
      product_name: product.product_name || product.sku || "Unknown product",
      units: 0,
      revenue: 0,
    };
    prior.units += number(item.quantity);
    prior.revenue += number(item.subtotal);
    productSales.set(key, prior);
  }
  const topProducts = [...productSales.values()]
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);
  const inventoryUnits = catalogData.inventoryRows.reduce(
    (sum, row) => sum + number(row.current_stock),
    0,
  );
  const inventoryValue = catalogData.inventoryRows.reduce(
    (sum, row) =>
      sum +
      number(row.current_stock) *
        number(productMap.get(row.product_id)?.cost_price),
    0,
  );
  const lowStockProducts = catalogData.products.filter(
    (product) =>
      product.stock_quantity > 0 &&
      product.stock_quantity <= product.reorder_threshold,
  );
  const outOfStockProducts = catalogData.products.filter(
    (product) => product.stock_quantity <= 0,
  );
  const healthyUnits = catalogData.products
    .filter((product) => product.stock_quantity > product.reorder_threshold)
    .reduce((sum, product) => sum + product.stock_quantity, 0);
  const lowStockUnits = lowStockProducts.reduce(
    (sum, product) => sum + product.stock_quantity,
    0,
  );
  const totalRevenue = completed.reduce(
    (sum, row) => sum + number(row.total_amount),
    0,
  );
  const totalCost = salesItems.reduce(
    (sum, row) =>
      sum +
      number(row.quantity) * number(productMap.get(row.product_id)?.cost_price),
    0,
  );
  const unitsSold = salesItems.reduce(
    (sum, row) => sum + number(row.quantity),
    0,
  );
  const purchaseItemsByOrder = new Map();
  for (const item of purchaseItems)
    purchaseItemsByOrder.set(
      item.purchase_id,
      (purchaseItemsByOrder.get(item.purchase_id) || 0) + number(item.quantity),
    );
  const validPurchases = purchaseRows.filter(
    (row) => String(row.status || "").toLowerCase() !== "cancelled",
  );
  const purchaseAmount = validPurchases.reduce(
    (sum, row) => sum + number(row.total_cost),
    0,
  );
  const unitsOrdered = validPurchases.reduce(
    (sum, row) => sum + number(purchaseItemsByOrder.get(row.purchase_id)),
    0,
  );
  const unitsReceived = purchaseRows
    .filter((row) => String(row.status || "").toLowerCase() === "received")
    .reduce(
      (sum, row) => sum + number(purchaseItemsByOrder.get(row.purchase_id)),
      0,
    );

  const monthlyWindow = txRows.filter((row) => {
    const date = dateKeyInManila(row.txn_datetime);
    return (
      (!query.historyFrom || date >= query.historyFrom) &&
      (!query.today || date <= query.today)
    );
  });
  const monthlyTotals = new Map();
  const statusCounts = { completed: 0, pending: 0, cancelled: 0, refunded: 0 };
  const hourlyCounts = new Array(24).fill(0);
  for (const row of monthlyWindow) {
    const status = String(row.status || "")
      .trim()
      .toLowerCase();
    if (Object.prototype.hasOwnProperty.call(statusCounts, status))
      statusCounts[status] += 1;
    if (status === "completed") {
      const month = dateKeyInManila(row.txn_datetime).slice(0, 7);
      monthlyTotals.set(
        month,
        (monthlyTotals.get(month) || 0) + number(row.total_amount),
      );
    }
    if (dateKeyInManila(row.txn_datetime) === query.today) {
      const date = new Date(row.txn_datetime);
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Manila",
        hour: "2-digit",
        hourCycle: "h23",
      }).formatToParts(date);
      const hour = Number(parts.find((part) => part.type === "hour")?.value);
      if (Number.isInteger(hour) && hour >= 0 && hour < 24)
        hourlyCounts[hour] += 1;
    }
  }
  const monthCount = Math.max(
    1,
    Math.min(120, Number(query.monthlyMonths || 60)),
  );
  const monthlyRows = Array.from({ length: monthCount }, (_, index) => {
    const date = new Date(`${query.today}T12:00:00+08:00`);
    date.setMonth(date.getMonth() - (monthCount - 1 - index));
    const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    return { month: `${month}-01`, net_sales: monthlyTotals.get(month) || 0 };
  });
  const period = dashboardKpis(txRows, query.from, query.to);
  const previousPeriod =
    query.previousFrom && query.previousTo
      ? dashboardKpis(txRows, query.previousFrom, query.previousTo)
      : null;
  const organizationName = scope.centralName;
  const overviewData = {
    organizationId: scope.centralId,
    organizationName,
    currency: scope.currency,
    salesAmount: totalRevenue,
    grossProfit: totalRevenue - totalCost,
    grossProfitIsEstimate: true,
    transactionCount: completed.length,
    salesLines: salesItems.length,
    productsCount: catalogData.products.length,
    customersCount: customersResult.count || 0,
    staffCount: staffResult.count || 0,
    inventoryUnits,
    healthyUnits,
    lowStockUnits,
    inventoryValue,
    inventoryValueBasis: "cost_price",
    lowStock: lowStockProducts.length,
    outOfStock: outOfStockProducts.length,
    purchaseAmount,
    unitsOrdered,
    unitsReceived,
    purchaseQuantityBasis: "countable_units",
    topProducts,
  };
  const recentTransactions = txRows.slice(0, 5).map((row) => ({
    id: row.transaction_id,
    transaction_no:
      row.reference_number ||
      `CL-${String(row.transaction_id || "")
        .slice(0, 8)
        .toUpperCase()}`,
    txn_code:
      row.reference_number ||
      `CL-${String(row.transaction_id || "")
        .slice(0, 8)
        .toUpperCase()}`,
    transaction_date: row.txn_datetime,
    occurred_at: row.txn_datetime,
    total: number(row.total_amount),
    total_amount: number(row.total_amount),
    status: String(row.status || "").toLowerCase(),
    organization_id: scope.centralId,
    organization_name: organizationName,
  }));
  return {
    organization: {
      id: scope.centralId,
      name: organizationName,
      org_name: scope.remoteName,
      currency_code: scope.currency,
      connected: true,
      source: "clothing",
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
      organization_id: scope.centralId,
      organization_name: organizationName,
      product_count: catalogData.products.length,
      inventory_units: inventoryUnits,
      net_sales: period.completed_amount,
      txn_count: period.completed_count,
    },
  };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store, max-age=0");
  res.setHeader("Vary", "Authorization");
  if (req.method !== "GET")
    return send(res, 405, { error: "Method not allowed" });
  let main;
  let clothing;
  try {
    ({ main, clothing } = clients());
    if (!(await authorize(req, main)))
      return send(res, 403, { error: "Super Admin access is required." });
    const scope = await resolveScope(main, clothing);
    const resource = req.query.resource;
    const query = req.query || {};

    if (resource === "organizations" || resource === "organization") {
      return send(res, 200, {
        count: 1,
        data: [
          {
            id: scope.centralId,
            name: scope.centralName,
            org_name: scope.remoteName,
            currency_code: scope.currency,
            connected: true,
            source: "clothing",
          },
        ],
      });
    }
    if (resource === "dashboard")
      return send(
        res,
        200,
        await cached(
          `org2:${scope.remoteId}:dashboard:${JSON.stringify(query)}`,
          DATA_TTL_MS,
          () => dashboardSource(clothing, scope, query),
        ),
      );
    if (resource === "categories")
      return send(res, 200, await categories(clothing, scope));
    if (resource === "staff")
      return send(res, 200, await staff(clothing, scope, query));
    if (resource === "suppliers")
      return send(res, 200, await suppliers(clothing, scope, query));
    if (resource === "activity" || resource === "audit-logs") {
      let events = await activity(clothing, scope);
      const search = safeSearch(query.search).toLowerCase();
      if (search)
        events = events.filter((event) =>
          `${event.action || ""} ${event.module || ""} ${event.actor_name || ""} ${event.entity_id || ""}`
            .toLowerCase()
            .includes(search),
        );
      if (query.module && query.module !== "all")
        events = events.filter((event) => event.module === query.module);
      return send(res, 200, paginate(events, query, 100));
    }

    const catalogData = await catalog(clothing, scope);
    if (resource === "products")
      return send(res, 200, await products(clothing, scope, query));
    if (resource === "inventory")
      return send(res, 200, await inventory(clothing, scope, query));
    if (resource === "purchases" || resource === "purchase-orders")
      return send(
        res,
        200,
        await purchases(clothing, scope, query, catalogData),
      );

    const txData = await transactionsData(clothing, scope, catalogData);
    if (resource === "customers")
      return send(
        res,
        200,
        await customers(clothing, scope, query, txData.transactions),
      );

    if (resource === "transactions") {
      let list = txData.transactions;
      if (query.from)
        list = list.filter(
          (t) => dateKeyInManila(t.transaction_date) >= query.from,
        );
      if (query.to)
        list = list.filter(
          (t) => dateKeyInManila(t.transaction_date) <= query.to,
        );
      if (query.status && query.status !== "all")
        list = list.filter((t) => t.status === query.status);
      if (query.method && query.method !== "all")
        list = list.filter((t) => t.payment_method === query.method);
      const search = safeSearch(query.search).toLowerCase();
      if (search)
        list = list.filter((t) =>
          `${t.txn_code} ${t.customer_name} ${t.first_product}`
            .toLowerCase()
            .includes(search),
        );
      return send(res, 200, paginate(list, query, 100));
    }
    if (resource === "dashboard-transactions") {
      let list = txData.transactions;
      if (query.from)
        list = list.filter(
          (t) => dateKeyInManila(t.transaction_date) >= query.from,
        );
      if (query.to)
        list = list.filter(
          (t) => dateKeyInManila(t.transaction_date) <= query.to,
        );
      const count = list.length;
      const page = Math.max(1, Number(query.page || 1));
      const limit = query.limit
        ? Math.min(5000, Math.max(1, Number(query.limit)))
        : count || 1;
      // Preserve the unpaged response used by the organization detail view,
      // but return full count + page slices for the company-wide history loader.
      const dataRows =
        query.page || query.limit
          ? list.slice((page - 1) * limit, page * limit)
          : list;
      return send(res, 200, {
        count,
        data: dataRows.map((t) => ({
          id: t.id,
          transaction_no: t.txn_code,
          txn_code: t.txn_code,
          transaction_date: t.transaction_date,
          occurred_at: t.transaction_date,
          total: t.total_amount,
          total_amount: t.total_amount,
          status: t.status,
          organization_id: scope.centralId,
          organization_name: scope.centralName,
        })),
      });
    }
    if (resource === "transaction-kpis") {
      let list = txData.transactions;
      if (query.from)
        list = list.filter(
          (t) => dateKeyInManila(t.transaction_date) >= query.from,
        );
      if (query.to)
        list = list.filter(
          (t) => dateKeyInManila(t.transaction_date) <= query.to,
        );
      const sum = (items) =>
        items.reduce((total, t) => total + number(t.total_amount), 0);
      const completed = list.filter((t) => t.status === "completed");
      const pending = list.filter((t) => t.status === "pending");
      const refunded = list.filter((t) =>
        ["refunded", "cancelled"].includes(t.status),
      );
      return send(res, 200, {
        total_count: list.length,
        total_amount: sum(list),
        completed_count: completed.length,
        completed_amount: sum(completed),
        pending_count: pending.length,
        pending_amount: sum(pending),
        refunded_count: refunded.length,
        refunded_amount: sum(refunded),
      });
    }
    if (resource === "customer-kpis") {
      const customerRows = await customersFor(clothing, scope);
      const cutoff = Date.now() - 30 * 86400000;
      const active = new Set(
        txData.transactions
          .filter(
            (t) =>
              String(t.status).toLowerCase() === "completed" &&
              new Date(t.transaction_date).getTime() >= cutoff,
          )
          .map((t) => t.customer_id)
          .filter(Boolean),
      );
      const spent = txData.transactions
        .filter((t) => t.status === "completed")
        .reduce((sum, t) => sum + number(t.total_amount), 0);
      return send(res, 200, {
        total: customerRows.length,
        new_30d: customerRows.filter(
          (c) =>
            new Date(c.registration_date || c.created_at).getTime() >= cutoff,
        ).length,
        active_30d: active.size,
        avg_lifetime: customerRows.length ? spent / customerRows.length : 0,
        vip: customerRows.filter(
          (c) => String(c.segment || "").toLowerCase() === "vip",
        ).length,
      });
    }
    if (resource === "reports" || resource === "summary") {
      return send(
        res,
        200,
        await reportFor(clothing, scope, catalogData, txData),
      );
    }
    if (resource === "overview") {
      const [staffRows, customerRows, purchaseOrders, report] =
        await Promise.all([
          staff(clothing, scope, { page: 1, limit: 1 }),
          customersFor(clothing, scope),
          purchaseOrdersFor(clothing, scope),
          reportFor(clothing, scope, catalogData, txData),
        ]);
      return send(
        res,
        200,
        await overview(
          clothing,
          scope,
          catalogData,
          txData,
          staffRows,
          customerRows,
          purchaseOrders,
          report,
        ),
      );
    }
    return send(res, 404, { error: "Unknown Clothing organization resource." });
  } catch (error) {
    console.error("Organization 2 (Clothing) API error:", error);
    return send(res, 500, {
      error: error?.message || "Unable to retrieve Clothing organization data.",
    });
  }
}
