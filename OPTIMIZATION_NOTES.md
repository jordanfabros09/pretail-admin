# Org data loading: what changed

**Server (api/org1, api/org2, api/_lib/serverCache.js)**
- Super Admin check (getUser + profile + role = 3 round trips) is remembered per token for 60 s, never past the token's own expiry. A revoked admin loses access within 60 s.
- Supabase clients are created once per warm instance.
- Org 2: the full catalog and every transaction used to be rebuilt on *every* request (twice for products/inventory). They are now built once and shared for 20 s, and concurrent requests share the same in-flight build. Org scope lookup is cached 5 min.
- Org 1 overview no longer downloads every sales line and staff row; it uses count queries (sales rows are only scanned if the summary view lacks a value).
- Paged reads fetch pages in parallel waves; chunked `IN` lookups run concurrently.

**Client**
- `src/lib/apiCache.js`: per-user cache with request de-duplication, stale-while-revalidate and reload persistence for the directory and overviews (sessionStorage). Cleared on sign-out / user change.
- `useQuery` accepts `{ peek, enabled }`: cached data paints instantly while a background refresh runs.
- Organizations list: directory and both overviews load in parallel (was a waterfall); hovering "Open" prefetches the detail page's data.
- Organization detail: opens without waiting on the directory when cached; only the Overview tab's 4 calls run on open (was 11); other tabs load when first opened.
- Paged company-wide lists fetch pages 2..N in parallel.

# UI / dashboard polish
- Charts: new gradient area trend (monthly sales, with average line and best month), gridlines + compact Y axes, shared hover tooltip, larger donut with per-organization amounts, stacked stock-health bar, ranked top-product bars.
- Loading: shimmer skeletons sized to each chart instead of bare spinners.
- Shared UI: stat cards (tinted icons, hover accent, tabular numbers), page ease-in, sticky blurred top bar, sidebar active glow, slim scrollbars.
