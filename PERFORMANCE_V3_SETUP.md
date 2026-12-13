# Super Admin Performance v3

This update preserves the current Super Admin interface and tenant integrations while changing the dashboard's data path.

## What changed

- The Dashboard now requests one compact `dashboard` payload from each connected organization instead of issuing separate overview, period, prior-period, chart-history, today, recent-transaction, and performance requests.
- Each organization API returns dashboard-ready summaries: KPI totals, 60-month sales buckets, status counts, hourly counts, top products, recent transactions, and performance data.
- The Furniture dashboard endpoint reads only the tables needed for the dashboard. It does not build the full 21-table operational snapshot used by detailed operational pages.
- The central Super Admin project stores the aggregated dashboard response in `public.super_admin_dashboard_cache`.
- Fresh cache entries are displayed immediately. Entries older than 60 seconds are displayed while the dashboard refreshes them in the background.
- The existing 1-year, 3-year, and 5-year chart windows remain supported. The dashboard layout, charts, cards, and navigation are not redesigned.

## Required setup — central Super Admin database only

1. Open the **central Super Admin Supabase project** (not Electronics, Clothing, or Furniture).
2. Open SQL Editor.
3. Run `supabase/migrations/20261213000001_dashboard_cache.sql`.
4. Confirm that `public.super_admin_dashboard_cache` exists.

Do not run this migration in any of the three tenant projects. Their schemas and records remain unchanged.

## Environment variables

No new environment variables are required. The existing server-side central credentials must be configured in local Vercel and in Vercel project settings:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

The existing organization credentials must remain configured:

- `ORG1_SUPABASE_URL`, `ORG1_SUPABASE_SERVICE_ROLE_KEY`
- `ORG2_SUPABASE_URL`, `ORG2_SUPABASE_SERVICE_ROLE_KEY`
- `ORG3_SUPABASE_URL`, `ORG3_SUPABASE_SERVICE_ROLE_KEY`

Keep service-role keys server-side. Do not add them to any `VITE_` variable or commit `.env.local`.

## Local verification

1. Preserve your existing `.env.local` file.
2. Install dependencies with `npm install` if needed.
3. Run `npx vercel dev` (not only `npm run dev`, because the API routes need the Vercel local server).
4. Sign in as Super Admin and open the Dashboard.
5. Confirm that all three organizations appear and that KPI totals, monthly sales, today's activity, recent transactions, and organization performance populate.
6. Refresh the page once. The second load should use the persistent central cache when the same date range and organization filter are selected.
7. Change between 1Y, 3Y, and 5Y chart windows and confirm the historical chart remains populated.
8. Open Electronics, Clothing, and Furniture detail pages and verify their detailed operational tables still load normally.

## Performance expectations

The central cache is intended to make repeat dashboard loads substantially faster. A cache miss must still collect current summaries from the three tenant projects, so first-load time depends on Supabase response times, the volume of historical transactions, and Vercel cold starts. The 5-second target is a warm-cache target, not a guarantee for a cold cache or a cold serverless instance. Measure the deployed dashboard before treating that target as achieved.

The stored payload is limited to dashboard aggregates and a small recent-transaction list; it is not a copy of tenant tables or a replacement for live detailed pages. The cache refresh window is 60 seconds.
