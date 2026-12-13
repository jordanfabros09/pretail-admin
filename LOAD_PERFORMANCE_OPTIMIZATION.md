# Super Admin load-performance update

This update improves the read-only organization loading path without changing tenant databases, schemas, records, RLS policies, or authentication rules.

## Changes

- The Organizations page now fetches the central directory and each tenant's lightweight organization record first. The organization table and connection indicators can render before operational KPI summaries finish.
- Organization KPI summaries load separately after the directory is available and are cached in the existing per-user browser cache.
- Furniture's server-side derived snapshot cache was increased from 20 seconds to 60 seconds.
- Furniture snapshot tables are fetched in batches of up to 8 independent table reads instead of 4, reducing sequential network wait while keeping concurrency bounded.
- Clothing's derived catalog/transaction cache was increased from 20 seconds to 60 seconds to reduce repeat rebuilds during dashboard navigation.

## Validation performed

- `node --check` passed for the changed Org 2 and Org 3 API route files.
- TypeScript's JSX parser passed for `src/pages/Organizations.jsx`.
- A full Vite production build could not be run in the authoring environment because the npm package cache is incomplete (`vite` is unavailable and offline dependency installation could not complete).

## Local verification

1. Replace the existing local Super Admin source with this package, preserving your existing `.env.local` outside the ZIP if present.
2. Run `npm install` if dependencies need refreshing.
3. Run `npx vercel dev`.
4. Open Organizations and confirm the directory appears before the KPI cards finish loading.
5. Open each organization and verify its totals, transactions, inventory, and Furniture-specific sections.
6. Compare selected totals against the source organization's own dashboard before deploying.

The tenant API routes remain read-only. No tenant database migration is required for this update.

## Superseded by Performance v3

The dashboard request fan-out and cache strategy described in this note were further consolidated in `PERFORMANCE_V3_SETUP.md`. Use the v3 setup guide as the current deployment reference.
