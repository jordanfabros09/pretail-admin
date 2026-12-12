# P Retail Super Admin — UI/UX polish notes

This release is a frontend-only refinement of the existing Super Admin application.

## What changed

- Added a global appearance provider with **Light**, **Dark**, and **System** modes. The preference is stored locally in the current browser and applies to sign-in, password reset, the protected application shell, Settings, and modal/page surfaces.
- Reworked the global color tokens so panels, surfaces, text, borders, form controls, shadows, skeleton loaders, and chart grid/axis/tooltip colors adapt to the active theme.
- Added a compact appearance switcher to the top bar and a matching Appearance section in Settings.
- Refined page headings, cards, KPI cards, tables, tabs, pagination, focus states, loading skeletons, and responsive spacing.
- Improved the login presentation and removed a reference to a missing `login-hero.jpg` image that caused a browser 404.
- Expanded the main dashboard with a transaction outcome distribution and clearer operating summaries alongside the existing multi-year sales trend, organization comparison, inventory health, hourly activity, and top products.
- Expanded the Organization Directory with per-organization performance cards.
- Added data-derived summaries and distributions to Organization Details tabs for products, staff, customers, suppliers, transactions, inventory, purchasing, activity, and reports. Where a visualization is based only on the loaded page, its label explicitly says so.
- Expanded the Reports workspace with a 1Y / 3Y / 5Y sales trend, average and best-month indicators, and an organization comparison for the selected period.
- Added page-level visual summaries to Suppliers, Purchases, Users & Staff, and Activity Logs. These are deliberately labeled as current-page summaries where they do not represent the complete filtered result set.

## Preserved without changes

- Supabase client configuration and environment variable names
- Organization 1 and Organization 2 API routes
- Server-side secret handling
- Supabase schemas, SQL migrations, RLS policies, and functions
- Existing shared API/data access helpers
- Package manifests and dependency versions
- Vercel routing/deployment configuration

No database migration is required for this UI/UX release.

## Verification

- 114 JavaScript/JSX source files passed a TypeScript compiler parser/transpile syntax check with zero syntax diagnostics.
- Compared with the supplied baseline ZIP, the `api/`, `supabase/`, `src/lib/`, `package.json`, `package-lock.json`, and `vercel.json` files are unchanged.
- A Vite production build was attempted but could not be completed in this workspace: `npm ci` timed out, and `npm run build` cannot find the Vite executable. The installed Node runtime here is v22.16.0; several locked dev dependencies declare minimum versions above this runtime. Run the build in your development environment with a compatible Node version and a completed dependency install before deployment.

## Recommended final check after extraction

```bash
npm ci
npm run lint
npm test
npm run build
```

Use a Node version satisfying the locked dependencies' engine requirements. Do not replace your existing `.env` or Vercel environment variables.
