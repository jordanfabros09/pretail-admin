# Organization 1 direct Supabase connection

The Super Admin app now has a separate public Supabase client for Organization 1 and a dashboard connection test card.

## Environment variables

Add these to the Super Admin project's local `.env` file and to the Super Admin Vercel project's Environment Variables:

```env
VITE_ORG1_SUPABASE_URL=https://qqziqhdvntuvqeyymmgb.supabase.co
VITE_ORG1_SUPABASE_ANON_KEY=YOUR_ORG1_PUBLISHABLE_OR_LEGACY_ANON_KEY
```

Keep the existing `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for the Super Admin project. Do not replace them. Never put a service-role or secret key in a `VITE_` variable.

## Test locally

1. Save `.env` in the project root.
2. Stop Vite with `Ctrl+C` and restart using `npm run dev`.
3. Sign in to Super Admin and open Dashboard.
4. Find **Organization 1 connection** and click **Test connection**.

## Test on Vercel

Add both Organization 1 variables to the Super Admin Vercel project for the required deployment environments, then redeploy. Open the dashboard and click **Test connection**.

The test reads only `organizations`, `fact_sales`, `fact_inventory`, and `fact_purchases`. The Organization 1 project must grant the `anon` role SELECT access and have matching SELECT RLS policies for these tables. This demo setup makes those selected tables publicly readable to anyone with the project's publishable/anon key; use demo data only.

This first step verifies the direct connection. It does not yet replace the existing dashboard metrics or connect Organization 1 data to every chart.


## Match Organization 1 Admin dashboard metrics

Run `ORG1_DASHBOARD_VIEW_ACCESS.sql` in the Organization 1 Supabase SQL Editor. It grants the public `anon` role SELECT access to the aggregate `v_dashboard_summary` and `v_top_products` views only. The Super Admin overview uses these views for active product count, active customer count, low-stock alerts, and top-product ranking so the displayed figures follow Organization 1's own dashboard definitions.
