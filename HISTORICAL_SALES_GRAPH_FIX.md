# Historical Sales Graph Fix

## Root cause

The Super Admin monthly sales chart was not receiving the full historical transaction set:

1. The company aggregator applied its generic default page size of 10 to date-filtered `dashboard-transactions` responses. The chart therefore saw only the newest ten transactions and rendered months with older sales as zero.
2. The Organization 1 and Organization 2 dashboard transaction endpoints also limited responses to 100 records and returned the truncated count, preventing the company aggregator from requesting later pages.
3. The sales charts were configured to show only eight months, despite older records being present.

## Changes made

- Date-filtered company dashboard chart queries now return the complete aggregated row set unless explicit pagination is requested.
- Organization 1 and Clothing dashboard transaction endpoints now return a true total count and support page/limit requests.
- Date-filtered transaction endpoints include the full end date using the next day as an exclusive upper bound.
- Dashboard and organization detail charts now offer 1Y, 3Y, and 5Y views; the default is 5Y.
- Month aggregation recognizes `completed` status regardless of capitalization and maps timestamps to the Asia/Manila calendar month.
- Multi-year chart labels include the year and are spaced to remain readable.
- Added regression tests for multi-year aggregation, Manila month boundaries, and full-history pagination.

## Database impact

No database schema changes or migrations are required. This is a Super Admin application/API code fix. Existing records are unchanged.

## Deployment

Deploy the updated Super Admin project to Vercel. Keep the existing Super Admin and organization environment variables unchanged. No new environment variables are needed for this graph fix.

## Verification

Static syntax checks passed for all 80 JSX files and the affected API/helper JavaScript files. Node-based regression checks passed for 60-month series creation, completed-sale aggregation, Manila month-boundary handling, and full-history/paged response selection. A full Vite production build and live Supabase/Vercel verification were not run in this environment because dependency installation could not complete and no live project credentials were available.
