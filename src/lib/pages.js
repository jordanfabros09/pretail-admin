import { lazy } from "react";

// Each screen is downloaded only when first needed. They are also preloaded quietly (and on hover),
// so a click on the sidebar swaps the page instantly instead of waiting for the screen to download.
const loaders = {
  "/dashboard": () => import("../pages/Dashboard"),
  "/profile": () => import("../pages/Profile"),
  "/organizations": () => import("../pages/Organizations"),
  "/organizations/:id": () => import("../pages/OrganizationDetail"),
  "/products": () => import("../pages/Products"),
  "/inventory": () => import("../pages/Inventory"),
  "/suppliers": () => import("../pages/Suppliers"),
  "/purchases": () => import("../pages/Purchases"),
  "/users": () => import("../pages/Users"),
  "/customers": () => import("../pages/Customers"),
  "/transactions": () => import("../pages/Transactions"),
  "/reports": () => import("../pages/Reports"),
  "/logs": () => import("../pages/ActivityLogs"),
  "/settings": () => import("../pages/Settings"),
};

const started = new Map();
function load(path) {
  if (!started.has(path))
    started.set(
      path,
      loaders[path]().catch((error) => {
        started.delete(path);
        throw error;
      }),
    );
  return started.get(path);
}

export const pages = Object.fromEntries(
  Object.keys(loaders).map((path) => [path, lazy(() => load(path))]),
);

/** Start downloading one screen (used when the pointer is over its sidebar link). */
export function preloadPage(path) {
  if (loaders[path]) void load(path).catch(() => {});
}

/** Download every screen, one at a time, once the browser is idle. */
export function preloadAllPages() {
  const queue = Object.keys(loaders);
  const next = () => {
    const path = queue.shift();
    if (!path) return;
    load(path)
      .catch(() => {})
      .finally(() => setTimeout(next, 300));
  };
  next();
}
