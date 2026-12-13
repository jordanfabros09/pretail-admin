import { createClient } from "@supabase/supabase-js";
import {
  allRowsParallel,
  cached,
  cachedAuthorize,
} from "../_lib/serverCache.js";

// Organization 3 (Furniture) is a separate Supabase project. Its operational schema
// represents one furniture business with department memberships (retail, manufacturing,
// logistics, and company-owner) rather than organization_id columns on every business row.
// This route is read-only and deliberately keeps the remote project keys and department IDs
// on the server. The central Super Admin organization UUID is the only ID sent to the browser.
const CENTRAL_SHORT_CODE = "FU";
const CACHE_TTL_MS = 60_000;
const AUTH_TTL_MS = 60_000;
const PAGE_SIZE = 1000;
const CLIENT_OPTIONS = {
  auth: { persistSession: false, autoRefreshToken: false },
};
const DEPARTMENT_SLUGS = [
  "retail",
  "manufacturing",
  "logistics",
  "company-owner",
];
const send = (res, status, body) => res.status(status).json(body);
const text = (value) => String(value ?? "").trim();
const number = (value) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const lower = (value) => text(value).toLowerCase();
const safeSearch = (value) =>
  lower(value)
    .replace(/[%,()*\\]/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 100);
const isoDate = (value) => {
  const raw = text(value);
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw.slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
};
const titleCase = (value) =>
  text(value)
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
const inRange = (value, query) => {
  const date = isoDate(value);
  if (!date) return false;
  if (query.from && date < query.from) return false;
  if (query.to && date > query.to) return false;
  return true;
};

// ---- Cost / gross profit -------------------------------------------------------------------
// The Furniture schema now carries product cost data. Column names are detected once (and cached)
// so the adapter keeps working whichever of these names the Furniture project uses, and falls back
// to "not recorded" when none exist.
const COST_COLUMNS = {
  productUnit: [
    "cost_price",
    "unit_cost",
    "cost",
    "production_cost",
    "standard_cost",
  ],
  itemUnit: [
    "unit_cost",
    "cost_price",
    "cost_at_sale",
    "unit_cost_at_sale",
    "cost",
  ],
  itemTotal: [
    "line_cost",
    "total_cost",
    "cost_amount",
    "cogs",
    "subtotal_cost",
  ],
};

// Dated unit costs from public.product_costs: several rows per product, each effective from a date.
// A missing table or unreadable rows simply means "no history"; other cost sources are tried instead.
async function loadCostHistory(db) {
  try {
    const list = await allRows(
      db,
      "product_costs",
      ["effective_date", "id"],
      "product_id,material_cost,labor_cost,overhead_cost,total_unit_cost,effective_date",
    );
    const byProduct = new Map();
    for (const row of list) {
      if (!row.product_id) continue;
      const unit =
        row.total_unit_cost != null
          ? number(row.total_unit_cost)
          : number(row.material_cost) +
            number(row.labor_cost) +
            number(row.overhead_cost);
      const entry = { date: isoDate(row.effective_date), unit };
      const current = byProduct.get(row.product_id) || [];
      current.push(entry);
      byProduct.set(row.product_id, current);
    }
    for (const entries of byProduct.values())
      entries.sort((a, b) => a.date.localeCompare(b.date));
    return byProduct.size ? byProduct : null;
  } catch {
    return null;
  }
}

async function detectCostColumns(db) {
  return cached("org3:supabase:cost-columns", 10 * 60 * 1000, async () => {
    const find = async (table, list) => {
      const hits = await Promise.all(
        list.map(async (column) => {
          const { error } = await db.from(table).select(column).limit(1);
          return !error;
        }),
      );
      return list.find((_, index) => hits[index]) || null;
    };
    const [productUnit, itemUnit, itemTotal, history] = await Promise.all([
      find("products", COST_COLUMNS.productUnit),
      find("order_items", COST_COLUMNS.itemUnit),
      find("order_items", COST_COLUMNS.itemTotal),
      loadCostHistory(db),
    ]);
    return { productUnit, itemUnit, itemTotal, history };
  });
}

const withColumns = (base, ...extra) =>
  [base, ...new Set(extra.filter(Boolean))].join(",");

/** Cost of one sold order line. Prefers a cost recorded on the line itself, then the product's cost. */
function lineCost(item, product, costs, saleDate) {
  if (!costs) return null;
  if (costs.itemTotal && item?.[costs.itemTotal] != null)
    return { cost: number(item[costs.itemTotal]), snapshot: true };
  if (costs.itemUnit && item?.[costs.itemUnit] != null)
    return {
      cost: number(item.quantity) * number(item[costs.itemUnit]),
      snapshot: true,
    };
  const history = costs.history?.get(item?.product_id);
  if (history?.length) {
    const day = isoDate(saleDate);
    // The cost in effect on the sale date; a sale before the first dated cost uses the earliest one (estimate).
    let match = null;
    for (const entry of history) if (!day || entry.date <= day) match = entry;
    return {
      cost: number(item.quantity) * (match || history[0]).unit,
      snapshot: Boolean(match),
    };
  }
  if (costs.productUnit && product?.[costs.productUnit] != null)
    return {
      cost: number(item.quantity) * number(product[costs.productUnit]),
      snapshot: false,
    };
  return null;
}

/** entries: [{ subtotal, costInfo }] for completed sales lines. */
function summarizeSalesCost(entries, totalRevenue) {
  const costed = entries.filter((entry) => entry.costInfo);
  if (!costed.length)
    return {
      available: false,
      cost: null,
      profit: null,
      isEstimate: false,
      coveragePercent: 0,
    };
  const cost = costed.reduce((sum, entry) => sum + entry.costInfo.cost, 0);
  const costedRevenue = costed.reduce((sum, entry) => sum + entry.subtotal, 0);
  const full = costed.length === entries.length;
  const revenueBase = full ? totalRevenue : costedRevenue;
  return {
    available: true,
    cost,
    profit: revenueBase - cost,
    // Estimate when some lines have no cost, or cost comes from the product's current cost
    // rather than a cost saved on the sale itself.
    isEstimate: !full || costed.some((entry) => !entry.costInfo.snapshot),
    coveragePercent: entries.length
      ? Math.round((costed.length / entries.length) * 100)
      : 0,
  };
}

let sharedClients;
function clients() {
  if (sharedClients) return sharedClients;
  const mainUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const mainKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const furnitureUrl = process.env.ORG3_SUPABASE_URL;
  const furnitureKey = process.env.ORG3_SUPABASE_SERVICE_ROLE_KEY;
  if (!mainUrl || !mainKey) {
    const error = new Error(
      "Super Admin server Supabase credentials are not configured.",
    );
    error.status = 503;
    throw error;
  }
  if (!furnitureUrl || !furnitureKey) {
    const error = new Error(
      "Furniture Supabase connection is not configured. Add ORG3_SUPABASE_URL and ORG3_SUPABASE_SERVICE_ROLE_KEY to the Super Admin server environment.",
    );
    error.status = 503;
    throw error;
  }
  sharedClients = {
    main: createClient(mainUrl, mainKey, CLIENT_OPTIONS),
    furniture: createClient(furnitureUrl, furnitureKey, CLIENT_OPTIONS),
  };
  return sharedClients;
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

function requestToken(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

async function rows(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data || [];
}

async function allRows(
  db,
  table,
  orderColumns = ["created_at", "id"],
  columns = "*",
) {
  return allRowsParallel(async (start, end) => {
    let query = db.from(table).select(columns);
    const ordering = Array.isArray(orderColumns)
      ? orderColumns
      : orderColumns
        ? [orderColumns]
        : [];
    for (const orderColumn of ordering) {
      query = query.order(orderColumn, { ascending: false, nullsFirst: false });
    }
    return rows(query.range(start, end));
  }, PAGE_SIZE);
}

async function resolveScope(main, furniture) {
  return cached("org3:supabase:scope", 5 * 60 * 1000, async () => {
    const [centralResult, departments] = await Promise.all([
      main
        .from("organizations")
        .select("id,short_code,name,is_active")
        .eq("short_code", CENTRAL_SHORT_CODE)
        .maybeSingle(),
      rows(
        furniture
          .from("organizations")
          .select("id,name,slug,description,created_at"),
      ),
    ]);
    if (centralResult.error)
      throw new Error(
        `Unable to resolve Furniture in the Super Admin directory: ${centralResult.error.message}`,
      );
    const central = centralResult.data;
    if (!central)
      throw new Error(
        "Furniture (FU) is missing from the Super Admin organization directory.",
      );
    if (central.is_active === false)
      throw new Error(
        "Furniture is inactive in the Super Admin organization directory.",
      );

    const bySlug = new Map(departments.map((row) => [lower(row.slug), row]));
    const missing = ["retail", "manufacturing", "logistics"].filter(
      (slug) => !bySlug.has(slug),
    );
    if (missing.length)
      throw new Error(
        `Furniture Supabase is missing required department records: ${missing.join(", ")}.`,
      );
    return {
      centralId: central.id,
      centralName: central.name || "Furniture",
      departments: Object.fromEntries(
        DEPARTMENT_SLUGS.map((slug) => [slug, bySlug.get(slug) || null]),
      ),
      departmentNames: DEPARTMENT_SLUGS.map(
        (slug) => bySlug.get(slug)?.name,
      ).filter(Boolean),
      currency: "PHP",
    };
  });
}

async function loadSnapshot(db, scope) {
  const key = `org3:supabase:snapshot:${scope.centralId}`;
  return cached(key, CACHE_TTL_MS, async () => {
    const costColumns = await detectCostColumns(db);
    const tables = [
      [
        "organizations",
        ["created_at", "id"],
        "id,name,slug,description,created_at",
      ],
      [
        "org_members",
        ["created_at", "id"],
        "id,org_id,user_id,role,created_at",
      ],
      [
        "profiles",
        ["created_at", "id"],
        "id,full_name,phone,address,role,is_active,created_at,updated_at",
      ],
      [
        "categories",
        ["created_at", "id"],
        "id,name,slug,description,created_at",
      ],
      [
        "products",
        ["created_at", "id"],
        withColumns(
          "id,category_id,name,slug,description,price,stock_quantity,reorder_level,image_url,is_active,created_at,updated_at",
          costColumns.productUnit,
        ),
      ],
      [
        "inventory_movements",
        ["created_at", "id"],
        "id,product_id,movement_type,quantity,previous_quantity,new_quantity,remarks,created_by,created_at",
      ],
      [
        "material_inventory",
        ["updated_at", "material_id"],
        "material_id,quantity_on_hand,updated_at",
      ],
      [
        "order_items",
        ["id"],
        withColumns(
          "id,order_id,product_id,product_name,quantity,unit_price,subtotal",
          costColumns.itemUnit,
          costColumns.itemTotal,
        ),
      ],
      [
        "orders",
        ["order_date", "id"],
        "id,order_number,customer_id,order_date,total_amount,payment_method,payment_status,status,delivery_address,contact_number,notes,created_at",
      ],
      [
        "transactions",
        ["transaction_date", "id"],
        "id,order_id,amount,payment_method,payment_status,transaction_date,reference_number",
      ],
      [
        "suppliers",
        ["created_at", "id"],
        "id,name,contact_name,email,phone,address,status,created_at",
      ],
      [
        "purchase_orders",
        ["created_at", "id"],
        "id,po_number,supplier_id,status,ordered_at,expected_at,notes,created_by,created_at",
      ],
      [
        "purchase_order_items",
        ["id"],
        "id,purchase_order_id,material_id,quantity,unit_cost,received_quantity",
      ],
      [
        "raw_materials",
        ["created_at", "id"],
        "id,sku,name,unit,reorder_level,unit_cost,created_at",
      ],
      [
        "production_orders",
        ["created_at", "id"],
        "id,production_number,product_id,product_name,quantity_planned,quantity_completed,status,priority,start_date,due_date,assigned_to,notes,created_by,created_at",
      ],
      [
        "production_order_materials",
        ["id"],
        "id,production_order_id,material_id,quantity_required,quantity_used",
      ],
      [
        "quality_checks",
        ["checked_at", "id"],
        "id,production_order_id,inspector_id,result,notes,checked_at",
      ],
      [
        "deliveries",
        ["created_at", "id"],
        "id,delivery_number,order_id,customer_name,address,contact_phone,driver_id,vehicle_id,scheduled_at,delivered_at,status,notes,created_by,created_at",
      ],
      [
        "delivery_events",
        ["created_at", "id"],
        "id,delivery_id,status,message,location_text,recorded_by,created_at",
      ],
      [
        "drivers",
        ["created_at", "id"],
        "id,user_id,full_name,phone,status,created_at",
      ],
      [
        "vehicles",
        ["created_at", "id"],
        "id,plate_number,vehicle_type,capacity_kg,status,created_at",
      ],
      // Old/new JSON audit payloads are intentionally not loaded; the Super Admin only needs the event index.
      [
        "audit_events",
        ["changed_at", "id"],
        "id,table_name,operation,record_id,actor_id,changed_at",
      ],
    ];
    // Load independent tables in bounded batches. Eight parallel table reads reduce
    // sequential round-trip wait time without launching every table at once.
    const values = [];
    const TABLE_BATCH_SIZE = 8;
    for (let start = 0; start < tables.length; start += TABLE_BATCH_SIZE) {
      const batch = await Promise.all(
        tables
          .slice(start, start + TABLE_BATCH_SIZE)
          .map(([table, order, columns]) => allRows(db, table, order, columns)),
      );
      values.push(...batch);
    }
    return {
      ...Object.fromEntries(
        tables.map(([table], index) => [table, values[index]]),
      ),
      costColumns,
    };
  });
}

function groupBy(rowsList, key) {
  const grouped = new Map();
  for (const row of rowsList) {
    const value = row?.[key];
    if (!value) continue;
    const current = grouped.get(value) || [];
    current.push(row);
    grouped.set(value, current);
  }
  return grouped;
}

function paginate(list, query = {}, maxLimit = 100) {
  const page = Math.max(1, Math.floor(number(query.page || 1)));
  const limit = Math.min(
    maxLimit,
    Math.max(1, Math.floor(number(query.limit || 10))),
  );
  return {
    count: list.length,
    data: list.slice((page - 1) * limit, page * limit),
  };
}

function buildModel(snapshot, scope) {
  const profiles = snapshot.profiles;
  const profileMap = new Map(profiles.map((profile) => [profile.id, profile]));
  const categoryMap = new Map(
    snapshot.categories.map((category) => [category.id, category]),
  );
  const supplierMap = new Map(
    snapshot.suppliers.map((supplier) => [supplier.id, supplier]),
  );
  const rawMaterialMap = new Map(
    snapshot.raw_materials.map((material) => [material.id, material]),
  );
  const productMap = new Map(
    snapshot.products.map((product) => [product.id, product]),
  );
  const driverMap = new Map(
    snapshot.drivers.map((driver) => [driver.id, driver]),
  );
  const vehicleMap = new Map(
    snapshot.vehicles.map((vehicle) => [vehicle.id, vehicle]),
  );
  const orderItemsByOrder = groupBy(snapshot.order_items, "order_id");
  const purchaseItemsByOrder = groupBy(
    snapshot.purchase_order_items,
    "purchase_order_id",
  );
  const productionMaterialsByOrder = groupBy(
    snapshot.production_order_materials,
    "production_order_id",
  );
  const qualityByProduction = groupBy(
    snapshot.quality_checks,
    "production_order_id",
  );
  const deliveryEventsByDelivery = groupBy(
    snapshot.delivery_events,
    "delivery_id",
  );
  const inventoryMovementsByProduct = groupBy(
    snapshot.inventory_movements,
    "product_id",
  );
  const transactionsByOrder = groupBy(snapshot.transactions, "order_id");
  const materialInventoryMap = new Map(
    snapshot.material_inventory.map((row) => [row.material_id, row]),
  );

  const products = snapshot.products.map((product) => {
    const stock = number(product.stock_quantity);
    const threshold = number(product.reorder_level);
    const movements = inventoryMovementsByProduct.get(product.id) || [];
    const lastMovement = movements.reduce(
      (latest, row) =>
        !latest || String(row.created_at) > String(latest)
          ? row.created_at
          : latest,
      null,
    );
    const status = product.is_active === false ? "inactive" : "active";
    return {
      id: product.id,
      product_id: product.id,
      product_code: product.id.slice(0, 8).toUpperCase(),
      sku: null,
      slug: product.slug,
      name: product.name,
      product_name: product.name,
      description: product.description,
      image_url: product.image_url,
      price: number(product.price),
      selling_price: number(product.price),
      cost_price:
        snapshot.costColumns?.productUnit &&
        product[snapshot.costColumns.productUnit] != null
          ? number(product[snapshot.costColumns.productUnit])
          : (snapshot.costColumns?.history?.get(product.id)?.at(-1)?.unit ??
            null),
      category_id: product.category_id,
      category_name: categoryMap.get(product.category_id)?.name || null,
      organization_id: scope.centralId,
      organization_name: scope.centralName,
      stock_quantity: stock,
      reorder_threshold: threshold,
      stock_status:
        stock <= 0
          ? "out_of_stock"
          : stock <= threshold
            ? "low_stock"
            : "in_stock",
      is_active: product.is_active !== false,
      status,
      created_at: product.created_at,
      updated_at: product.updated_at,
      last_movement_at:
        lastMovement || product.updated_at || product.created_at,
    };
  });
  const productMapNormalized = new Map(
    products.map((product) => [product.id, product]),
  );

  const categories = snapshot.categories.map((category) => ({
    id: category.id,
    category_id: category.id,
    category_name: category.name,
    name: category.name,
    description: category.description,
    product_count: products.filter(
      (product) => product.category_id === category.id,
    ).length,
    status: "active",
    created_at: category.created_at,
    organization_id: scope.centralId,
    organization_name: scope.centralName,
  }));

  const normalizedOrders = snapshot.orders
    .map((order) => {
      const items = orderItemsByOrder.get(order.id) || [];
      const firstItem = items[0];
      const profile = profileMap.get(order.customer_id);
      const relatedTransactions = transactionsByOrder.get(order.id) || [];
      const payment = relatedTransactions
        .slice()
        .sort((a, b) =>
          String(b.transaction_date || "").localeCompare(
            String(a.transaction_date || ""),
          ),
        )[0];
      const rawStatus = lower(order.status || "pending");
      const paymentStatus = lower(
        payment?.payment_status || order.payment_status || "pending",
      );
      // Normalize source-specific fulfillment stages into the company-wide status buckets,
      // while retaining raw_status/display_status for exact Furniture status visibility.
      const status =
        paymentStatus === "refunded" || rawStatus === "refunded"
          ? "refunded"
          : rawStatus === "delivered"
            ? "completed"
            : ["pending", "confirmed", "processing", "shipped"].includes(
                  rawStatus,
                )
              ? "pending"
              : rawStatus;
      const displayStatus =
        paymentStatus === "refunded" ? "Refunded" : titleCase(rawStatus);
      return {
        id: order.id,
        order_id: order.id,
        txn_code: order.order_number,
        transaction_no: order.order_number,
        order_number: order.order_number,
        transaction_date: order.order_date || order.created_at,
        occurred_at: order.order_date || order.created_at,
        customer_id: order.customer_id,
        customer_name: profile?.full_name || "Customer record unavailable",
        total: number(order.total_amount),
        total_amount: number(order.total_amount),
        amount: number(payment?.amount ?? order.total_amount),
        payment_method: order.payment_method || payment?.payment_method || "—",
        payment_status: paymentStatus,
        payment_reference: payment?.reference_number || null,
        status,
        raw_status: rawStatus,
        display_status: displayStatus,
        item_count: items.length,
        first_product:
          firstItem?.product_name ||
          productMap.get(firstItem?.product_id)?.name ||
          "—",
        units: items.reduce((sum, item) => sum + number(item.quantity), 0),
        delivery_address: order.delivery_address,
        contact_number: order.contact_number,
        notes: order.notes,
        organization_id: scope.centralId,
        organization_name: scope.centralName,
      };
    })
    .sort((a, b) =>
      String(b.transaction_date || "").localeCompare(
        String(a.transaction_date || ""),
      ),
    );
  const orderMap = new Map(normalizedOrders.map((order) => [order.id, order]));

  const salesItems = [];
  for (const order of normalizedOrders) {
    if (order.status !== "completed") continue;
    const sourceItems = orderItemsByOrder.get(order.id) || [];
    for (const item of sourceItems) {
      const product = productMap.get(item.product_id);
      salesItems.push({
        product_id: item.product_id,
        product_name: item.product_name || product?.name || "Unknown product",
        quantity: number(item.quantity),
        subtotal: number(
          item.subtotal ?? number(item.quantity) * number(item.unit_price),
        ),
        costInfo: lineCost(
          item,
          product,
          snapshot.costColumns,
          order.transaction_date,
        ),
      });
    }
  }

  const topProductsMap = new Map();
  for (const item of salesItems) {
    const key = item.product_id || item.product_name;
    const current = topProductsMap.get(key) || {
      product_key: key,
      product_name: item.product_name,
      units: 0,
      revenue: 0,
    };
    current.units += item.quantity;
    current.revenue += item.subtotal;
    topProductsMap.set(key, current);
  }
  const topProducts = [...topProductsMap.values()]
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);

  const ordersByCustomer = groupBy(snapshot.orders, "customer_id");
  const customers = profiles
    .filter((profile) => lower(profile.role) === "customer")
    .map((profile) => {
      const orders = (ordersByCustomer.get(profile.id) || [])
        .map((order) => orderMap.get(order.id))
        .filter(Boolean);
      const completed = orders.filter((order) => order.status === "completed");
      const lastOrder = orders
        .slice()
        .sort((a, b) =>
          String(b.transaction_date || "").localeCompare(
            String(a.transaction_date || ""),
          ),
        )[0];
      return {
        id: profile.id,
        customer_id: profile.id,
        customer_code: profile.id.slice(0, 8).toUpperCase(),
        full_name: profile.full_name || "Unnamed customer",
        phone: profile.phone,
        address: profile.address,
        email: null,
        segment: null,
        purchases: completed.length,
        total_spent: completed.reduce(
          (sum, order) => sum + order.total_amount,
          0,
        ),
        last_txn_at: lastOrder?.transaction_date || null,
        registration_date: profile.created_at,
        status: profile.is_active === false ? "inactive" : "active",
        is_active: profile.is_active !== false,
        organization_id: scope.centralId,
        organization_name: scope.centralName,
      };
    })
    .sort((a, b) =>
      String(b.last_txn_at || b.registration_date || "").localeCompare(
        String(a.last_txn_at || a.registration_date || ""),
      ),
    );

  const departmentMap = new Map(
    snapshot.organizations.map((organization) => [
      organization.id,
      organization,
    ]),
  );
  const membersByUser = groupBy(snapshot.org_members, "user_id");
  // Staff come from profiles (every non-customer account). Department memberships are optional extra detail:
  // an administrator can exist in profiles without any org_members row.
  const staff = profiles
    .filter((profile) => lower(profile.role) !== "customer")
    .map((profile) => {
      const memberships = membersByUser.get(profile.id) || [];
      const departmentsForUser = memberships.map((membership) => {
        const department = departmentMap.get(membership.org_id);
        return {
          name: department?.name || "Department",
          slug: department?.slug || "",
          role: membership.role,
        };
      });
      const roles = departmentsForUser.map(
        (department) => `${department.name}: ${department.role}`,
      );
      return {
        id: profile.id,
        user_id: profile.id,
        staff_code: profile.id.slice(0, 8).toUpperCase(),
        full_name: profile.full_name || "Unnamed staff member",
        email: null,
        phone: profile.phone,
        role: [titleCase(profile.role), ...roles].filter(Boolean).join(" · "),
        departments: departmentsForUser.map((department) => department.name),
        is_active: profile.is_active !== false,
        last_login_at: null,
        created_at: profile.created_at,
        organization_id: scope.centralId,
        organization_name: scope.centralName,
      };
    });

  const purchaseOrders = snapshot.purchase_orders
    .map((order) => {
      const items = purchaseItemsByOrder.get(order.id) || [];
      const supplier = supplierMap.get(order.supplier_id);
      const lineItems = items.map((item) => {
        const material = rawMaterialMap.get(item.material_id);
        return {
          id: item.id,
          material_id: item.material_id,
          product_name: material?.name || material?.sku || "Raw material",
          quantity: number(item.quantity),
          received_quantity: number(item.received_quantity),
          unit: material?.unit || "unit",
          unit_cost: number(item.unit_cost),
          subtotal: number(item.quantity) * number(item.unit_cost),
        };
      });
      const quantityByUnit = new Map();
      for (const item of lineItems) {
        const unit = text(item.unit) || "unit";
        const current = quantityByUnit.get(unit) || { ordered: 0, received: 0 };
        current.ordered += item.quantity;
        current.received += item.received_quantity;
        quantityByUnit.set(unit, current);
      }
      const quantityDisplay =
        [...quantityByUnit.entries()]
          .map(
            ([unit, values]) =>
              `${values.ordered.toLocaleString("en-US")} ${unit}`,
          )
          .join(" · ") || "—";
      const receivedDisplay =
        [...quantityByUnit.entries()]
          .map(
            ([unit, values]) =>
              `${values.received.toLocaleString("en-US")} ${unit}`,
          )
          .join(" · ") || "—";
      const rawStatus = lower(order.status);
      const normalizedStatus = rawStatus.includes("cancel")
        ? "cancelled"
        : !rawStatus.includes("partial") &&
            (rawStatus.includes("received") || rawStatus.includes("complete"))
          ? "received"
          : "pending";
      return {
        id: order.id,
        purchase_id: order.id,
        purchase_order_no: order.po_number,
        po_number: order.po_number,
        purchase_date: order.ordered_at || order.created_at,
        expected_date: order.expected_at,
        supplier_id: order.supplier_id,
        supplier_name: supplier?.name || "Supplier record unavailable",
        status: normalizedStatus,
        raw_status: rawStatus,
        display_status: titleCase(rawStatus),
        notes: order.notes,
        // Quantities may use different raw-material units (kg, sheets, pieces, etc.).
        // Keep a human-readable per-unit summary instead of adding unlike quantities.
        total_units: null,
        units_received: null,
        quantity_display: quantityDisplay,
        received_display: receivedDisplay,
        item_count: lineItems.length,
        total_amount: lineItems.reduce((sum, item) => sum + item.subtotal, 0),
        items: lineItems,
        created_at: order.created_at,
        organization_id: scope.centralId,
        organization_name: scope.centralName,
      };
    })
    .sort((a, b) =>
      String(b.purchase_date || "").localeCompare(
        String(a.purchase_date || ""),
      ),
    );
  const purchasesBySupplier = groupBy(purchaseOrders, "supplier_id");
  const suppliers = snapshot.suppliers
    .map((supplier) => {
      const orders = purchasesBySupplier.get(supplier.id) || [];
      return {
        id: supplier.id,
        supplier_id: supplier.id,
        supplier_code: supplier.id.slice(0, 8).toUpperCase(),
        supplier_name: supplier.name,
        contact_person: supplier.contact_name,
        email: supplier.email,
        phone: supplier.phone,
        address: supplier.address,
        status: supplier.status,
        purchase_order_count: orders.length,
        purchase_amount: orders
          .filter((order) => order.status !== "cancelled")
          .reduce((sum, order) => sum + order.total_amount, 0),
        created_at: supplier.created_at,
        organization_id: scope.centralId,
        organization_name: scope.centralName,
      };
    })
    .sort((a, b) =>
      String(a.supplier_name).localeCompare(String(b.supplier_name)),
    );

  const inventory = products.map((product) => ({
    id: product.id,
    product_id: product.id,
    name: product.name,
    product_name: product.name,
    sku: product.sku,
    slug: product.slug,
    product_code: product.product_code,
    warehouse_name: "Finished goods",
    location: "Finished goods inventory",
    stock_quantity: product.stock_quantity,
    reorder_threshold: product.reorder_threshold,
    stock_status: product.stock_status,
    last_movement_at: product.last_movement_at,
    unit_price: product.price,
    stock_value: product.stock_quantity * product.price,
    organization_id: scope.centralId,
    organization_name: scope.centralName,
  }));
  const inventoryUnits = inventory.reduce(
    (sum, row) => sum + row.stock_quantity,
    0,
  );
  const inventoryValue = inventory.reduce(
    (sum, row) => sum + row.stock_value,
    0,
  );
  const lowStockProducts = products.filter(
    (product) => product.stock_status === "low_stock",
  );
  const outOfStockProducts = products.filter(
    (product) => product.stock_status === "out_of_stock",
  );
  const healthyProducts = products.filter(
    (product) => product.stock_status === "in_stock",
  );

  const rawMaterials = snapshot.raw_materials.map((material) => {
    const current = materialInventoryMap.get(material.id);
    const onHand = number(current?.quantity_on_hand);
    const reorder = number(material.reorder_level);
    return {
      id: material.id,
      material_id: material.id,
      sku: material.sku,
      name: material.name,
      unit: material.unit,
      unit_cost: number(material.unit_cost),
      quantity_on_hand: onHand,
      reorder_level: reorder,
      stock_status:
        onHand <= 0
          ? "out_of_stock"
          : onHand <= reorder
            ? "low_stock"
            : "in_stock",
      updated_at: current?.updated_at || material.created_at,
      organization_id: scope.centralId,
      organization_name: scope.centralName,
    };
  });

  const productionMaterials = snapshot.production_order_materials;
  const productionOrders = snapshot.production_orders
    .map((order) => {
      const materials = productionMaterialsByOrder.get(order.id) || [];
      const quality = qualityByProduction.get(order.id) || [];
      const assigned = profileMap.get(order.assigned_to);
      const planned = number(order.quantity_planned);
      const completed = number(order.quantity_completed);
      return {
        id: order.id,
        production_order_id: order.id,
        production_number: order.production_number,
        product_id: order.product_id,
        product_name:
          order.product_name ||
          productMap.get(order.product_id)?.name ||
          "Unspecified product",
        quantity_planned: planned,
        quantity_completed: completed,
        progress_percent:
          planned > 0
            ? Math.min(100, Math.round((completed / planned) * 100))
            : 0,
        status: lower(order.status),
        priority: lower(order.priority),
        start_date: order.start_date,
        due_date: order.due_date,
        assigned_to: order.assigned_to,
        assigned_to_name: assigned?.full_name || null,
        material_count: materials.length,
        quantity_required: materials.reduce(
          (sum, item) => sum + number(item.quantity_required),
          0,
        ),
        quantity_used: materials.reduce(
          (sum, item) => sum + number(item.quantity_used),
          0,
        ),
        quality_check_count: quality.length,
        notes: order.notes,
        created_at: order.created_at,
        organization_id: scope.centralId,
        organization_name: scope.centralName,
      };
    })
    .sort((a, b) =>
      String(b.created_at || "").localeCompare(String(a.created_at || "")),
    );
  const productionSummary = {
    total: productionOrders.length,
    open: productionOrders.filter(
      (order) => !["completed", "cancelled"].includes(order.status),
    ).length,
    completed: productionOrders.filter((order) => order.status === "completed")
      .length,
    overdue: productionOrders.filter(
      (order) =>
        order.due_date &&
        order.due_date < isoDate(new Date()) &&
        !["completed", "cancelled"].includes(order.status),
    ).length,
    planned_units: productionOrders.reduce(
      (sum, order) => sum + order.quantity_planned,
      0,
    ),
    completed_units: productionOrders.reduce(
      (sum, order) => sum + order.quantity_completed,
      0,
    ),
  };

  const drivers = snapshot.drivers
    .map((driver) => ({
      id: driver.id,
      driver_id: driver.id,
      driver_name: driver.full_name,
      full_name: driver.full_name,
      user_id: driver.user_id,
      profile_name: profileMap.get(driver.user_id)?.full_name || null,
      phone: driver.phone,
      status: lower(driver.status),
      created_at: driver.created_at,
      organization_id: scope.centralId,
      organization_name: scope.centralName,
    }))
    .sort((a, b) => String(a.driver_name).localeCompare(String(b.driver_name)));
  const vehicles = snapshot.vehicles
    .map((vehicle) => ({
      id: vehicle.id,
      vehicle_id: vehicle.id,
      plate_number: vehicle.plate_number,
      vehicle_type: vehicle.vehicle_type,
      capacity_kg: number(vehicle.capacity_kg),
      status: lower(vehicle.status),
      created_at: vehicle.created_at,
      organization_id: scope.centralId,
      organization_name: scope.centralName,
    }))
    .sort((a, b) =>
      String(a.plate_number).localeCompare(String(b.plate_number)),
    );
  const deliveries = snapshot.deliveries
    .map((delivery) => {
      const driver = driverMap.get(delivery.driver_id);
      const vehicle = vehicleMap.get(delivery.vehicle_id);
      const events = deliveryEventsByDelivery.get(delivery.id) || [];
      return {
        id: delivery.id,
        delivery_id: delivery.id,
        delivery_number: delivery.delivery_number,
        order_id: delivery.order_id,
        order_number: orderMap.get(delivery.order_id)?.order_number || null,
        customer_name: delivery.customer_name,
        address: delivery.address,
        contact_phone: delivery.contact_phone,
        driver_id: delivery.driver_id,
        driver_name:
          driver?.full_name ||
          profileMap.get(driver?.user_id)?.full_name ||
          "Unassigned",
        vehicle_id: delivery.vehicle_id,
        vehicle_plate: vehicle?.plate_number || "Unassigned",
        scheduled_at: delivery.scheduled_at,
        delivered_at: delivery.delivered_at,
        status: lower(delivery.status),
        notes: delivery.notes,
        event_count: events.length,
        created_at: delivery.created_at,
        organization_id: scope.centralId,
        organization_name: scope.centralName,
      };
    })
    .sort((a, b) =>
      String(b.scheduled_at || b.created_at || "").localeCompare(
        String(a.scheduled_at || a.created_at || ""),
      ),
    );
  const deliverySummary = {
    total: deliveries.length,
    pending: deliveries.filter((item) =>
      ["pending", "scheduled", "assigned"].includes(item.status),
    ).length,
    in_transit: deliveries.filter((item) =>
      ["in_transit", "out_for_delivery", "dispatched"].includes(item.status),
    ).length,
    delivered: deliveries.filter((item) =>
      ["delivered", "completed"].includes(item.status),
    ).length,
    exceptions: deliveries.filter((item) =>
      ["failed", "returned", "cancelled"].includes(item.status),
    ).length,
  };

  const qualityChecks = snapshot.quality_checks
    .map((check) => {
      const production = productionOrders.find(
        (item) => item.id === check.production_order_id,
      );
      return {
        id: check.id,
        production_order_id: check.production_order_id,
        production_number:
          production?.production_number || "Production order unavailable",
        product_name: production?.product_name || "—",
        inspector_id: check.inspector_id,
        inspector_name:
          profileMap.get(check.inspector_id)?.full_name || "Unassigned",
        result: titleCase(check.result),
        result_value: lower(check.result),
        notes: check.notes,
        checked_at: check.checked_at,
        organization_id: scope.centralId,
        organization_name: scope.centralName,
      };
    })
    .sort((a, b) =>
      String(b.checked_at || "").localeCompare(String(a.checked_at || "")),
    );

  const auditActivities = snapshot.audit_events.map((event) => ({
    id: `audit-${event.id}`,
    created_at: event.changed_at,
    module: titleCase(event.table_name),
    action: `${titleCase(event.operation)} ${titleCase(event.table_name)}`,
    actor_name:
      profileMap.get(event.actor_id)?.full_name || "System / unknown user",
    entity_id: event.record_id,
    organization_id: scope.centralId,
    organization_name: scope.centralName,
  }));
  const movementActivities = snapshot.inventory_movements.map((movement) => ({
    id: `movement-${movement.id}`,
    created_at: movement.created_at,
    module: "Inventory",
    action: `${titleCase(movement.movement_type)} · ${number(movement.quantity)} units`,
    actor_name:
      profileMap.get(movement.created_by)?.full_name || "System / unknown user",
    entity_id: movement.product_id,
    details: {
      previous_quantity: movement.previous_quantity,
      new_quantity: movement.new_quantity,
      remarks: movement.remarks,
    },
    organization_id: scope.centralId,
    organization_name: scope.centralName,
  }));
  const deliveryActivities = snapshot.delivery_events.map((event) => ({
    id: `delivery-${event.id}`,
    created_at: event.created_at,
    module: "Deliveries",
    action: `${titleCase(event.status)}${event.message ? ` · ${event.message}` : ""}`,
    actor_name:
      profileMap.get(event.recorded_by)?.full_name || "System / unknown user",
    entity_id: event.delivery_id,
    details: { location_text: event.location_text },
    organization_id: scope.centralId,
    organization_name: scope.centralName,
  }));
  const qualityActivities = qualityChecks.map((check) => ({
    id: `quality-${check.id}`,
    created_at: check.checked_at,
    module: "Quality",
    action: `Quality check · ${check.result}`,
    actor_name: check.inspector_name,
    entity_id: check.production_order_id,
    details: { notes: check.notes, production_number: check.production_number },
    organization_id: scope.centralId,
    organization_name: scope.centralName,
  }));
  const activity = [
    ...auditActivities,
    ...movementActivities,
    ...deliveryActivities,
    ...qualityActivities,
  ].sort((a, b) =>
    String(b.created_at || "").localeCompare(String(a.created_at || "")),
  );

  const completedOrders = normalizedOrders.filter(
    (order) => order.status === "completed",
  );
  const totalRevenue = completedOrders.reduce(
    (sum, order) => sum + order.total_amount,
    0,
  );
  const unitsSold = completedOrders.reduce(
    (sum, order) => sum + order.units,
    0,
  );
  const activeStaff = staff.filter((person) => person.is_active).length;
  const salesCost = summarizeSalesCost(salesItems, totalRevenue);
  const report = {
    products_count: products.length,
    sales: {
      amount: totalRevenue,
      cost: salesCost.cost,
      profit: salesCost.profit,
      profit_available: salesCost.available,
      transactions: completedOrders.length,
      units: unitsSold,
      profit_is_estimate: salesCost.isEstimate,
      cost_coverage_percent: salesCost.coveragePercent,
    },
    inventory: {
      units: inventoryUnits,
      value: inventoryValue,
      value_basis: "selling_price",
      healthy_units: healthyProducts.reduce(
        (sum, product) => sum + product.stock_quantity,
        0,
      ),
      low_stock_units: lowStockProducts.reduce(
        (sum, product) => sum + product.stock_quantity,
        0,
      ),
      low_stock: lowStockProducts.length,
      out_of_stock: outOfStockProducts.length,
    },
    purchases: {
      available: true,
      amount: purchaseOrders
        .filter((order) => order.status !== "cancelled")
        .reduce((sum, order) => sum + order.total_amount, 0),
      ordered: null,
      received: null,
      quantity_basis: "mixed_units",
      unit_basis: "raw_materials",
    },
    manufacturing: productionSummary,
    deliveries: deliverySummary,
  };
  const overview = {
    organizationId: scope.centralId,
    organizationName: scope.centralName,
    currency: scope.currency,
    salesAmount: totalRevenue,
    grossProfit: salesCost.profit,
    grossProfitAvailable: salesCost.available,
    grossProfitIsEstimate: salesCost.isEstimate,
    salesCost: salesCost.cost,
    transactionCount: completedOrders.length,
    salesLines: salesItems.length,
    productsCount: products.length,
    customersCount: customers.length,
    staffCount: staff.length,
    inventoryUnits,
    healthyUnits: report.inventory.healthy_units,
    lowStockUnits: report.inventory.low_stock_units,
    inventoryValue,
    inventoryValueBasis: "selling_price",
    lowStock: lowStockProducts.length,
    outOfStock: outOfStockProducts.length,
    purchaseAmount: report.purchases.amount,
    unitsOrdered: null,
    unitsReceived: null,
    purchaseQuantityBasis: "mixed_units",
    topProducts,
    productionOrders: productionSummary.total,
    openProductionOrders: productionSummary.open,
    completedProductionOrders: productionSummary.completed,
    deliveries: deliverySummary.total,
    pendingDeliveries: deliverySummary.pending,
    deliveriesInTransit: deliverySummary.in_transit,
    deliveredCount: deliverySummary.delivered,
  };
  const customerKpis = (() => {
    const cutoff = Date.now() - 30 * 86400000;
    const activeBuyers = new Set(
      completedOrders
        .filter((order) => new Date(order.transaction_date).getTime() >= cutoff)
        .map((order) => order.customer_id)
        .filter(Boolean),
    );
    const newCustomers = customers.filter(
      (customer) => new Date(customer.registration_date).getTime() >= cutoff,
    ).length;
    return {
      total: customers.length,
      new_30d: newCustomers,
      active_30d: activeBuyers.size,
      vip: null,
      vip_available: false,
      avg_lifetime: customers.length ? totalRevenue / customers.length : 0,
    };
  })();
  const transactionKpis = (() => {
    const pendingStatuses = new Set([
      "pending",
      "confirmed",
      "processing",
      "shipped",
    ]);
    const refundedOrCancelled = normalizedOrders.filter(
      (order) =>
        order.status === "cancelled" || order.payment_status === "refunded",
    );
    const pending = normalizedOrders.filter((order) =>
      pendingStatuses.has(order.status),
    );
    return {
      total_count: normalizedOrders.length,
      total_amount: normalizedOrders.reduce(
        (sum, order) => sum + order.total_amount,
        0,
      ),
      completed_count: completedOrders.length,
      completed_amount: totalRevenue,
      pending_count: pending.length,
      pending_amount: pending.reduce(
        (sum, order) => sum + order.total_amount,
        0,
      ),
      refunded_count: refundedOrCancelled.length,
      refunded_amount: refundedOrCancelled.reduce(
        (sum, order) => sum + order.total_amount,
        0,
      ),
    };
  })();
  const staffSummary = {
    total: staff.length,
    active: activeStaff,
    inactive: staff.length - activeStaff,
    managers: staff.filter((person) =>
      /owner|manager|admin|super_admin/i.test(person.role),
    ).length,
  };
  const productSummary = {
    total: products.length,
    active: products.filter((product) => product.is_active).length,
    inactive: products.filter((product) => !product.is_active).length,
    in_stock: products.filter((product) => product.stock_status === "in_stock")
      .length,
    low_stock: lowStockProducts.length,
    out_of_stock: outOfStockProducts.length,
  };
  const inventorySummary = {
    units: inventoryUnits,
    value: inventoryValue,
    low_stock: lowStockProducts.length,
    out_of_stock: outOfStockProducts.length,
    healthy_units: report.inventory.healthy_units,
    value_basis: "selling_price",
  };

  return {
    scope,
    products,
    categories,
    normalizedOrders,
    orderItemsByOrder,
    customers,
    staff,
    suppliers,
    purchaseOrders,
    inventory,
    rawMaterials,
    productionOrders,
    productionSummary,
    deliveries,
    deliverySummary,
    drivers,
    vehicles,
    qualityChecks,
    activity,
    report,
    overview,
    customerKpis,
    transactionKpis,
    staffSummary,
    productSummary,
    inventorySummary,
    topProducts,
    snapshot,
  };
}

async function getModel(db, scope) {
  return cached(
    `org3:supabase:model:${scope.centralId}`,
    CACHE_TTL_MS,
    async () => {
      const snapshot = await loadSnapshot(db, scope);
      return buildModel(snapshot, scope);
    },
  );
}

function filterSearch(list, fields, query) {
  const search = safeSearch(query.search);
  if (!search) return list;
  return list.filter((row) =>
    fields.some((field) => lower(row[field]).includes(search)),
  );
}

function resourceOrganizations(scope) {
  return {
    count: 1,
    data: [
      {
        id: scope.centralId,
        canonical_id: scope.centralId,
        short_code: CENTRAL_SHORT_CODE,
        name: scope.centralName,
        org_name: "Furniture Manufacturing, Retail & Logistics",
        currency_code: scope.currency,
        connected: true,
        source: "furniture",
        departments: scope.departmentNames,
      },
    ],
  };
}

function filterTransactions(list, query) {
  let filtered = list;
  if (query.from || query.to)
    filtered = filtered.filter((row) => inRange(row.transaction_date, query));
  if (query.status && query.status !== "all") {
    const status = lower(query.status);
    filtered = filtered.filter(
      (row) =>
        row.status === (status === "delivered" ? "completed" : status) ||
        row.raw_status === status,
    );
  }
  if (query.method && query.method !== "all")
    filtered = filtered.filter(
      (row) => lower(row.payment_method) === lower(query.method),
    );
  return filterSearch(
    filtered,
    ["txn_code", "customer_name", "first_product", "payment_method"],
    query,
  );
}

function inventoryActivityRows(model, query) {
  let list = model.inventory;
  if (query.stock && query.stock !== "all")
    list = list.filter((row) => row.stock_status === lower(query.stock));
  list = filterSearch(
    list,
    ["name", "sku", "slug", "product_code", "category_name"],
    query,
  );
  return list;
}

function dateFilteredTransactions(model, query) {
  return model.normalizedOrders.filter((row) =>
    inRange(row.transaction_date, query),
  );
}

function nextDayStartIso(value) {
  const date = new Date(`${value}T00:00:00+08:00`);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString();
}

function dashboardKpis(transactions, from, to) {
  const selected = transactions.filter((row) =>
    inRange(row.transaction_date, { from, to }),
  );
  const sum = (list) =>
    list.reduce((total, row) => total + number(row.total_amount), 0);
  const completed = selected.filter((row) => row.status === "completed");
  const pending = selected.filter((row) => row.status === "pending");
  const exceptions = selected.filter(
    (row) => row.status === "cancelled" || row.payment_status === "refunded",
  );
  return {
    total_count: selected.length,
    total_amount: sum(selected),
    completed_count: completed.length,
    completed_amount: sum(completed),
    pending_count: pending.length,
    pending_amount: sum(pending),
    refunded_count: exceptions.length,
    refunded_amount: sum(exceptions),
  };
}

async function fetchChunkedByIds(db, table, idColumn, ids, columns) {
  const unique = [...new Set((ids || []).filter(Boolean))];
  const chunks = [];
  for (let start = 0; start < unique.length; start += 200)
    chunks.push(unique.slice(start, start + 200));
  const output = [];
  for (let start = 0; start < chunks.length; start += 10) {
    const result = await Promise.all(
      chunks
        .slice(start, start + 10)
        .map((chunk) =>
          allRowsParallel(
            (from, to) =>
              rows(
                db
                  .from(table)
                  .select(columns)
                  .in(idColumn, chunk)
                  .range(from, to),
              ),
            PAGE_SIZE,
          ),
        ),
    );
    for (const list of result) output.push(...list);
  }
  return output;
}

async function dashboardSource(main, db, scope, query) {
  const dateBounds = [query.historyFrom, query.from, query.previousFrom]
    .filter(Boolean)
    .sort();
  const startDate = dateBounds[0] || query.historyFrom;
  const endDate =
    [query.today, query.to, query.previousTo].filter(Boolean).sort().at(-1) ||
    query.today;

  const costColumns = await detectCostColumns(db);
  const [
    products,
    profiles,
    memberships,
    orders,
    paymentRows,
    purchaseOrders,
    purchaseItems,
  ] = await Promise.all([
    allRows(
      db,
      "products",
      ["id"],
      withColumns(
        "id,name,price,stock_quantity,reorder_level,is_active",
        costColumns.productUnit,
      ),
    ),
    allRows(db, "profiles", ["id"], "id,full_name,role"),
    allRows(db, "org_members", ["id"], "id,user_id"),
    allRowsParallel((from, to) => {
      let q = db
        .from("orders")
        .select(
          "id,order_number,customer_id,order_date,total_amount,payment_method,payment_status,status,created_at",
        )
        .order("order_date", { ascending: false, nullsFirst: false });
      if (startDate) q = q.gte("order_date", `${startDate}T00:00:00+08:00`);
      if (endDate) {
        const upper = nextDayStartIso(endDate);
        if (upper) q = q.lt("order_date", upper);
      }
      return rows(q.range(from, to));
    }, PAGE_SIZE),
    allRowsParallel((from, to) => {
      let q = db
        .from("transactions")
        .select(
          "id,order_id,amount,payment_method,payment_status,transaction_date,reference_number",
        )
        .order("transaction_date", { ascending: false, nullsFirst: false });
      if (startDate)
        q = q.gte("transaction_date", `${startDate}T00:00:00+08:00`);
      if (endDate) {
        const upper = nextDayStartIso(endDate);
        if (upper) q = q.lt("transaction_date", upper);
      }
      return rows(q.range(from, to));
    }, PAGE_SIZE),
    allRows(db, "purchase_orders", ["id"], "id,status"),
    allRows(
      db,
      "purchase_order_items",
      ["id"],
      "id,purchase_order_id,quantity,unit_cost",
    ),
  ]);

  const profileMap = new Map(profiles.map((profile) => [profile.id, profile]));
  const customerProfiles = profiles.filter(
    (profile) => lower(profile.role) === "customer",
  );
  const staffUserIds = new Set(
    memberships
      .map((member) => member.user_id)
      .filter((id) => {
        const profile = profileMap.get(id);
        return profile && lower(profile.role) !== "customer";
      }),
  );
  const productMap = new Map(products.map((product) => [product.id, product]));
  const latestPaymentByOrder = new Map();
  for (const payment of paymentRows) {
    const prior = latestPaymentByOrder.get(payment.order_id);
    if (
      !prior ||
      String(payment.transaction_date || "") >
        String(prior.transaction_date || "")
    )
      latestPaymentByOrder.set(payment.order_id, payment);
  }
  const normalizedOrders = orders
    .map((order) => {
      const payment = latestPaymentByOrder.get(order.id);
      const rawStatus = lower(order.status || "pending");
      const paymentStatus = lower(
        payment?.payment_status || order.payment_status || "pending",
      );
      const status =
        paymentStatus === "refunded" || rawStatus === "refunded"
          ? "refunded"
          : rawStatus === "delivered"
            ? "completed"
            : ["pending", "confirmed", "processing", "shipped"].includes(
                  rawStatus,
                )
              ? "pending"
              : rawStatus;
      return {
        id: order.id,
        order_id: order.id,
        txn_code: order.order_number,
        transaction_no: order.order_number,
        transaction_date: order.order_date || order.created_at,
        total: number(order.total_amount),
        total_amount: number(order.total_amount),
        payment_method: order.payment_method || payment?.payment_method || "—",
        payment_status: paymentStatus,
        status,
        raw_status: rawStatus,
        customer_id: order.customer_id,
        customer_name:
          profileMap.get(order.customer_id)?.full_name ||
          "Customer record unavailable",
        organization_id: scope.centralId,
        organization_name: scope.centralName,
      };
    })
    .sort((a, b) =>
      String(b.transaction_date || "").localeCompare(
        String(a.transaction_date || ""),
      ),
    );

  const completedOrderIds = normalizedOrders
    .filter((order) => order.status === "completed")
    .map((order) => order.id);
  const orderItems = await fetchChunkedByIds(
    db,
    "order_items",
    "order_id",
    completedOrderIds,
    withColumns(
      "id,order_id,product_id,product_name,quantity,unit_price,subtotal",
      costColumns.itemUnit,
      costColumns.itemTotal,
    ),
  );
  const completedOrderSet = new Set(completedOrderIds);
  const salesItems = orderItems.filter((item) =>
    completedOrderSet.has(item.order_id),
  );
  const productTotals = new Map();
  for (const item of salesItems) {
    const product = productMap.get(item.product_id);
    const key = item.product_id || item.product_name || "unknown";
    const current = productTotals.get(key) || {
      product_key: key,
      product_name: item.product_name || product?.name || "Unknown product",
      units: 0,
      revenue: 0,
    };
    current.units += number(item.quantity);
    current.revenue += number(
      item.subtotal ?? number(item.quantity) * number(item.unit_price),
    );
    productTotals.set(key, current);
  }
  const topProducts = [...productTotals.values()]
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);

  const inventoryUnits = products.reduce(
    (sum, product) => sum + number(product.stock_quantity),
    0,
  );
  const inventoryValue = products.reduce(
    (sum, product) =>
      sum + number(product.stock_quantity) * number(product.price),
    0,
  );
  const healthyUnits = products
    .filter(
      (product) =>
        number(product.stock_quantity) > number(product.reorder_level),
    )
    .reduce((sum, product) => sum + number(product.stock_quantity), 0);
  const lowStockProducts = products.filter(
    (product) =>
      number(product.stock_quantity) > 0 &&
      number(product.stock_quantity) <= number(product.reorder_level),
  );
  const outOfStockProducts = products.filter(
    (product) => number(product.stock_quantity) <= 0,
  );
  const completed = normalizedOrders.filter(
    (order) => order.status === "completed",
  );
  const totalRevenue = completed.reduce(
    (sum, order) => sum + order.total_amount,
    0,
  );
  const purchaseAmount = purchaseOrders
    .filter((order) => !lower(order.status).includes("cancel"))
    .reduce((sum, order) => {
      return (
        sum +
        purchaseItems
          .filter((item) => item.purchase_order_id === order.id)
          .reduce(
            (subtotal, item) =>
              subtotal + number(item.quantity) * number(item.unit_cost),
            0,
          )
      );
    }, 0);

  const monthlyWindow = normalizedOrders.filter((row) =>
    inRange(row.transaction_date, { from: query.historyFrom, to: query.today }),
  );
  const monthlyTotals = new Map();
  const statusCounts = { completed: 0, pending: 0, cancelled: 0, refunded: 0 };
  const hourlyCounts = new Array(24).fill(0);
  for (const row of monthlyWindow) {
    if (Object.prototype.hasOwnProperty.call(statusCounts, row.status))
      statusCounts[row.status] += 1;
    if (row.status === "completed") {
      const month = isoDate(row.transaction_date).slice(0, 7);
      monthlyTotals.set(
        month,
        (monthlyTotals.get(month) || 0) + row.total_amount,
      );
    }
    if (isoDate(row.transaction_date) === query.today) {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Manila",
        hour: "2-digit",
        hourCycle: "h23",
      }).formatToParts(new Date(row.transaction_date));
      const hour = Number(parts.find((part) => part.type === "hour")?.value);
      if (Number.isInteger(hour) && hour >= 0 && hour < 24)
        hourlyCounts[hour] += 1;
    }
  }
  const monthCount = Math.max(
    1,
    Math.min(120, number(query.monthlyMonths || 60)),
  );
  const monthlyRows = Array.from({ length: monthCount }, (_, index) => {
    const date = new Date(`${query.today}T12:00:00+08:00`);
    date.setMonth(date.getMonth() - (monthCount - 1 - index));
    const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    return { month: `${month}-01`, net_sales: monthlyTotals.get(month) || 0 };
  });
  const period = dashboardKpis(normalizedOrders, query.from, query.to);
  const previousPeriod =
    query.previousFrom && query.previousTo
      ? dashboardKpis(normalizedOrders, query.previousFrom, query.previousTo)
      : null;
  const orderDateById = new Map(
    normalizedOrders.map((order) => [order.id, order.transaction_date]),
  );
  const dashboardCost = summarizeSalesCost(
    salesItems.map((item) => ({
      subtotal: number(
        item.subtotal ?? number(item.quantity) * number(item.unit_price),
      ),
      costInfo: lineCost(
        item,
        productMap.get(item.product_id),
        costColumns,
        orderDateById.get(item.order_id),
      ),
    })),
    totalRevenue,
  );
  const overview = {
    organizationId: scope.centralId,
    organizationName: scope.centralName,
    currency: scope.currency,
    salesAmount: totalRevenue,
    grossProfit: dashboardCost.profit,
    grossProfitAvailable: dashboardCost.available,
    grossProfitIsEstimate: dashboardCost.isEstimate,
    salesCost: dashboardCost.cost,
    transactionCount: completed.length,
    salesLines: salesItems.length,
    productsCount: products.length,
    customersCount: customerProfiles.length,
    staffCount: staffUserIds.size,
    inventoryUnits,
    healthyUnits,
    lowStockUnits: lowStockProducts.reduce(
      (sum, product) => sum + number(product.stock_quantity),
      0,
    ),
    inventoryValue,
    inventoryValueBasis: "selling_price",
    lowStock: lowStockProducts.length,
    outOfStock: outOfStockProducts.length,
    purchaseAmount,
    unitsOrdered: null,
    unitsReceived: null,
    purchaseQuantityBasis: "mixed_units",
    topProducts,
  };
  const recentTransactions = normalizedOrders.slice(0, 5).map((order) => {
    const firstItem = orderItems.find((item) => item.order_id === order.id);
    return {
      ...order,
      first_product:
        firstItem?.product_name ||
        productMap.get(firstItem?.product_id)?.name ||
        "—",
    };
  });
  return {
    organization: {
      id: scope.centralId,
      name: scope.centralName,
      org_name: "Furniture Manufacturing, Retail & Logistics",
      currency_code: scope.currency,
      connected: true,
      source: "furniture",
    },
    overview,
    period,
    previousPeriod,
    monthlyRows,
    statusCounts,
    todayHourly: hourlyCounts.map((txn_count, hour) => ({ hour, txn_count })),
    todayCount: hourlyCounts.reduce((sum, count) => sum + count, 0),
    recentTransactions,
    performance: {
      organization_id: scope.centralId,
      organization_name: scope.centralName,
      product_count: products.length,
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

  try {
    const { main, furniture } = clients();
    const token = requestToken(req);
    const authorized = await cachedAuthorize(token, AUTH_TTL_MS, () =>
      verifySuperAdmin(token, main),
    );
    if (!authorized)
      return send(res, 403, { error: "Super Admin access is required." });

    const scope = await resolveScope(main, furniture);
    const resource = text(req.query.resource);
    const query = req.query || {};
    const known = new Set([
      "health",
      "organizations",
      "organization",
      "dashboard",
      "overview",
      "summary",
      "reports",
      "products",
      "categories",
      "staff",
      "customers",
      "customer-kpis",
      "suppliers",
      "transactions",
      "dashboard-transactions",
      "transaction-kpis",
      "inventory",
      "activity",
      "audit-logs",
      "purchases",
      "purchase-orders",
      "manufacturing",
      "production-materials",
      "raw-materials",
      "deliveries",
      "delivery-events",
      "drivers",
      "vehicles",
      "inventory-movements",
      "quality",
    ]);
    if (!known.has(resource))
      return send(res, 404, { error: "Unknown Furniture resource." });

    if (resource === "health") {
      return send(res, 200, {
        ok: true,
        organization: scope.centralName,
        source: "supabase",
        read_only: true,
        departments: scope.departmentNames,
      });
    }
    if (resource === "organizations" || resource === "organization")
      return send(res, 200, resourceOrganizations(scope));
    if (resource === "dashboard")
      return send(
        res,
        200,
        await cached(
          `org3:${scope.centralId}:dashboard:${JSON.stringify(query)}`,
          CACHE_TTL_MS,
          () => dashboardSource(main, furniture, scope, query),
        ),
      );

    // Load and cache the operational snapshot only for data resources. Health and directory
    // requests stay lightweight and do not fetch the whole company dataset.
    const model = await getModel(furniture, scope);
    if (resource === "overview") return send(res, 200, model.overview);
    if (resource === "reports" || resource === "summary")
      return send(res, 200, model.report);
    if (resource === "categories") return send(res, 200, model.categories);

    if (resource === "products") {
      let list = model.products;
      if (query.category && query.category !== "all")
        list = list.filter(
          (row) =>
            row.category_name === query.category ||
            row.category_id === query.category,
        );
      if (query.lifecycle === "active")
        list = list.filter((row) => row.is_active);
      if (query.lifecycle === "inactive")
        list = list.filter((row) => !row.is_active);
      if (query.stock && query.stock !== "all")
        list = list.filter((row) => row.stock_status === lower(query.stock));
      list = filterSearch(
        list,
        ["name", "sku", "slug", "product_code", "category_name"],
        query,
      );
      const page = paginate(list, query);
      return send(res, 200, { ...page, summary: model.productSummary });
    }
    if (resource === "inventory") {
      const list = inventoryActivityRows(model, query);
      return send(res, 200, {
        ...paginate(list, query),
        summary: model.inventorySummary,
      });
    }
    if (resource === "staff") {
      let list = model.staff;
      if (query.status === "active") list = list.filter((row) => row.is_active);
      if (query.status === "inactive")
        list = list.filter((row) => !row.is_active);
      if (query.role && query.role !== "all")
        list = list.filter((row) =>
          lower(row.role).includes(lower(query.role)),
        );
      list = filterSearch(
        list,
        ["full_name", "staff_code", "role", "departments"],
        query,
      );
      const pageResult = paginate(list, query);
      // Emails live in Furniture's login records, not in profiles. Read them (read-only) for administrator rows only.
      pageResult.data = await Promise.all(
        pageResult.data.map(async (row) => {
          if (row.email || !/admin/i.test(row.role || "")) return row;
          try {
            const { data } = await furniture.auth.admin.getUserById(
              row.user_id,
            );
            return { ...row, email: data?.user?.email || null };
          } catch {
            return row;
          }
        }),
      );
      return send(res, 200, { ...pageResult, summary: model.staffSummary });
    }
    if (resource === "customers") {
      let list = model.customers;
      if (query.status === "active") list = list.filter((row) => row.is_active);
      if (query.status === "inactive")
        list = list.filter((row) => !row.is_active);
      // Furniture profiles do not store customer segments or VIP membership.
      if (query.status === "vip") list = [];
      list = filterSearch(
        list,
        ["full_name", "customer_code", "phone", "address"],
        query,
      );
      return send(res, 200, paginate(list, query));
    }
    if (resource === "customer-kpis") return send(res, 200, model.customerKpis);
    if (resource === "suppliers") {
      let list = model.suppliers;
      if (query.status && query.status !== "all")
        list = list.filter((row) => lower(row.status) === lower(query.status));
      list = filterSearch(
        list,
        ["supplier_name", "supplier_code", "contact_person", "email", "phone"],
        query,
      );
      return send(res, 200, paginate(list, query));
    }
    if (resource === "transactions")
      return send(
        res,
        200,
        paginate(filterTransactions(model.normalizedOrders, query), query, 100),
      );
    if (resource === "dashboard-transactions") {
      const list = dateFilteredTransactions(model, query);
      const wantsPaging = query.page || query.limit;
      const page = Math.max(1, Math.floor(number(query.page || 1)));
      const limit = Math.min(
        5000,
        Math.max(1, Math.floor(number(query.limit || list.length || 1))),
      );
      const data = wantsPaging
        ? list.slice((page - 1) * limit, page * limit)
        : list;
      return send(res, 200, {
        count: list.length,
        data: data.map((row) => ({
          id: row.id,
          transaction_no: row.txn_code,
          txn_code: row.txn_code,
          transaction_date: row.transaction_date,
          occurred_at: row.occurred_at,
          total: row.total,
          total_amount: row.total_amount,
          status: row.status,
          display_status: row.display_status,
          organization_id: scope.centralId,
          organization_name: scope.centralName,
        })),
      });
    }
    if (resource === "transaction-kpis") {
      const list = dateFilteredTransactions(model, query);
      const pendingStatuses = new Set([
        "pending",
        "confirmed",
        "processing",
        "shipped",
      ]);
      const completed = list.filter((row) => row.status === "completed");
      const pending = list.filter((row) => pendingStatuses.has(row.status));
      const exceptions = list.filter(
        (row) =>
          row.status === "cancelled" || row.payment_status === "refunded",
      );
      const total = (rowsList) =>
        rowsList.reduce((sum, row) => sum + number(row.total_amount), 0);
      return send(res, 200, {
        total_count: list.length,
        total_amount: total(list),
        completed_count: completed.length,
        completed_amount: total(completed),
        pending_count: pending.length,
        pending_amount: total(pending),
        refunded_count: exceptions.length,
        refunded_amount: total(exceptions),
      });
    }
    if (resource === "purchases" || resource === "purchase-orders") {
      let list = model.purchaseOrders;
      if (query.status && query.status !== "all")
        list = list.filter((row) => row.status === lower(query.status));
      list = filterSearch(
        list,
        ["purchase_order_no", "supplier_name", "status", "raw_status"],
        query,
      );
      return send(res, 200, paginate(list, query));
    }
    if (resource === "manufacturing") {
      let list = model.productionOrders;
      if (query.status && query.status !== "all")
        list = list.filter((row) => lower(row.status) === lower(query.status));
      if (query.priority && query.priority !== "all")
        list = list.filter(
          (row) => lower(row.priority) === lower(query.priority),
        );
      list = filterSearch(
        list,
        [
          "production_number",
          "product_name",
          "assigned_to_name",
          "status",
          "priority",
        ],
        query,
      );
      return send(res, 200, {
        ...paginate(list, query),
        summary: model.productionSummary,
        raw_materials: paginate(
          model.rawMaterials,
          { page: 1, limit: 100 },
          100,
        ),
      });
    }
    if (resource === "production-materials") {
      const productionMap = new Map(
        model.productionOrders.map((row) => [row.id, row]),
      );
      const materialMap = new Map(
        model.rawMaterials.map((row) => [row.id, row]),
      );
      let list = model.snapshot.production_order_materials.map((row) => {
        const production = productionMap.get(row.production_order_id);
        const material = materialMap.get(row.material_id);
        return {
          id: row.id,
          production_order_id: row.production_order_id,
          production_number:
            production?.production_number || "Production order unavailable",
          product_name: production?.product_name || "—",
          material_id: row.material_id,
          material_sku: material?.sku || "—",
          material_name: material?.name || "Raw material unavailable",
          unit: material?.unit || "unit",
          quantity_required: number(row.quantity_required),
          quantity_used: number(row.quantity_used),
          remaining_quantity: Math.max(
            0,
            number(row.quantity_required) - number(row.quantity_used),
          ),
          organization_id: scope.centralId,
          organization_name: scope.centralName,
        };
      });
      list = filterSearch(
        list,
        ["production_number", "product_name", "material_sku", "material_name"],
        query,
      );
      return send(res, 200, {
        ...paginate(list, query),
        summary: {
          total: model.snapshot.production_order_materials.length,
          production_orders: new Set(
            model.snapshot.production_order_materials.map(
              (row) => row.production_order_id,
            ),
          ).size,
        },
      });
    }
    if (resource === "inventory-movements") {
      const productsById = new Map(model.products.map((row) => [row.id, row]));
      const profilesById = new Map(
        model.snapshot.profiles.map((row) => [row.id, row]),
      );
      let list = model.snapshot.inventory_movements
        .map((row) => {
          const product = productsById.get(row.product_id);
          const delta =
            number(row.new_quantity) - number(row.previous_quantity);
          return {
            id: row.id,
            product_id: row.product_id,
            product_name: product?.name || "Product unavailable",
            sku: product?.sku || null,
            slug: product?.slug || null,
            movement_type: lower(row.movement_type),
            quantity: number(row.quantity),
            quantity_delta: delta,
            previous_quantity: number(row.previous_quantity),
            new_quantity: number(row.new_quantity),
            remarks: row.remarks,
            actor_id: row.created_by,
            actor_name:
              profilesById.get(row.created_by)?.full_name ||
              "System / unknown user",
            created_at: row.created_at,
            organization_id: scope.centralId,
            organization_name: scope.centralName,
          };
        })
        .sort((a, b) =>
          String(b.created_at || "").localeCompare(String(a.created_at || "")),
        );
      if (query.type && query.type !== "all")
        list = list.filter((row) => row.movement_type === lower(query.type));
      list = filterSearch(
        list,
        [
          "product_name",
          "sku",
          "slug",
          "movement_type",
          "remarks",
          "actor_name",
        ],
        query,
      );
      const summary = {
        total: list.length,
        stock_in: list.filter((row) => row.quantity_delta > 0).length,
        stock_out: list.filter((row) => row.quantity_delta < 0).length,
        net_quantity_change: list.reduce(
          (sum, row) => sum + row.quantity_delta,
          0,
        ),
      };
      return send(res, 200, { ...paginate(list, query), summary });
    }
    if (resource === "raw-materials") {
      let list = model.rawMaterials;
      if (query.stock && query.stock !== "all")
        list = list.filter((row) => row.stock_status === lower(query.stock));
      list = filterSearch(list, ["name", "sku", "unit"], query);
      return send(res, 200, {
        ...paginate(list, query),
        summary: {
          total: list.length,
          low_stock: model.rawMaterials.filter(
            (row) => row.stock_status === "low_stock",
          ).length,
          out_of_stock: model.rawMaterials.filter(
            (row) => row.stock_status === "out_of_stock",
          ).length,
          in_stock: model.rawMaterials.filter((row) => row.quantity_on_hand > 0)
            .length,
        },
      });
    }
    if (resource === "drivers") {
      let list = model.drivers;
      if (query.status && query.status !== "all")
        list = list.filter((row) => row.status === lower(query.status));
      list = filterSearch(list, ["driver_name", "phone", "status"], query);
      return send(res, 200, {
        ...paginate(list, query),
        summary: {
          total: model.drivers.length,
          active: model.drivers.filter((row) =>
            ["active", "available", "on_duty"].includes(row.status),
          ).length,
          inactive: model.drivers.filter(
            (row) => !["active", "available", "on_duty"].includes(row.status),
          ).length,
        },
      });
    }
    if (resource === "vehicles") {
      let list = model.vehicles;
      if (query.status && query.status !== "all")
        list = list.filter((row) => row.status === lower(query.status));
      list = filterSearch(
        list,
        ["plate_number", "vehicle_type", "status"],
        query,
      );
      return send(res, 200, {
        ...paginate(list, query),
        summary: {
          total: model.vehicles.length,
          active: model.vehicles.filter((row) =>
            ["active", "available", "in_service"].includes(row.status),
          ).length,
          inactive: model.vehicles.filter(
            (row) =>
              !["active", "available", "in_service"].includes(row.status),
          ).length,
        },
      });
    }
    if (resource === "deliveries") {
      let list = model.deliveries;
      if (query.status && query.status !== "all")
        list = list.filter((row) => lower(row.status) === lower(query.status));
      list = filterSearch(
        list,
        [
          "delivery_number",
          "customer_name",
          "address",
          "driver_name",
          "vehicle_plate",
          "status",
        ],
        query,
      );
      return send(res, 200, {
        ...paginate(list, query),
        summary: model.deliverySummary,
      });
    }
    if (resource === "delivery-events") {
      const profilesById = new Map(
        model.snapshot.profiles.map((profile) => [profile.id, profile]),
      );
      const deliveriesById = new Map(
        model.deliveries.map((delivery) => [delivery.id, delivery]),
      );
      let events = model.snapshot.delivery_events
        .map((event) => ({
          id: event.id,
          delivery_id: event.delivery_id,
          delivery_number:
            deliveriesById.get(event.delivery_id)?.delivery_number || null,
          status: lower(event.status),
          message: event.message,
          location_text: event.location_text,
          recorded_by: event.recorded_by,
          actor_name:
            profilesById.get(event.recorded_by)?.full_name ||
            "System / unknown user",
          created_at: event.created_at,
          organization_id: scope.centralId,
          organization_name: scope.centralName,
        }))
        .sort((a, b) =>
          String(b.created_at || "").localeCompare(String(a.created_at || "")),
        );
      if (query.status && query.status !== "all")
        events = events.filter((row) => row.status === lower(query.status));
      events = filterSearch(
        events,
        ["delivery_number", "status", "message", "location_text", "actor_name"],
        query,
      );
      return send(res, 200, paginate(events, query));
    }
    if (resource === "quality") {
      let list = model.qualityChecks;
      if (query.result && query.result !== "all")
        list = list.filter(
          (row) => lower(row.result_value) === lower(query.result),
        );
      list = filterSearch(
        list,
        [
          "production_number",
          "product_name",
          "inspector_name",
          "result",
          "notes",
        ],
        query,
      );
      const summary = {
        total: model.qualityChecks.length,
        passed: model.qualityChecks.filter((row) =>
          ["pass", "passed", "approved"].includes(row.result_value),
        ).length,
        failed: model.qualityChecks.filter((row) =>
          ["fail", "failed", "rejected"].includes(row.result_value),
        ).length,
      };
      return send(res, 200, { ...paginate(list, query), summary });
    }
    if (resource === "activity" || resource === "audit-logs") {
      let list = model.activity;
      if (query.module && query.module !== "all")
        list = list.filter((row) => lower(row.module) === lower(query.module));
      list = filterSearch(
        list,
        ["module", "action", "actor_name", "entity_id"],
        query,
      );
      return send(res, 200, paginate(list, query, 100));
    }

    return send(res, 404, { error: "Unknown Furniture resource." });
  } catch (error) {
    console.error("Organization 3 (Furniture) API error:", error);
    const status =
      Number(error?.status) >= 400 && Number(error.status) < 600
        ? Number(error.status)
        : 500;
    return send(res, status, {
      error:
        error?.message || "Unable to retrieve Furniture organization data.",
    });
  }
}
