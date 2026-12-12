# Organization 2 (P Retail Clothing) — Super Admin connection

This integration adds a **read-only server-side connection** from the Super Admin portal to the separate P Retail Clothing Supabase project.

## Architecture

- The Super Admin database remains the central company directory and identity provider.
- The Clothing application keeps its own operational database and its existing `org_id`-scoped tables.
- Super Admin reads Clothing operational records through `/api/org2/:resource`.
- The API authenticates the incoming Super Admin access token against the central Supabase project and requires an active `super_admin` role.
- The API resolves the central organization with short code `CL` and the remote organization by `org_name = P Retail Clothing`.
- No operational tables are copied, renamed, merged, or recreated. Super Admin's organization UUID is used as the canonical display ID in the portal; the remote Clothing UUID remains server-side.
- All changes and transactions must continue to be made in the Clothing Admin application. This Super Admin integration is read-only.

## Required server environment variables

Add these **server-only** variables to the Super Admin deployment (Vercel → Project → Settings → Environment Variables):

```env
ORG2_SUPABASE_URL=https://YOUR_CLOTHING_PROJECT.supabase.co
ORG2_SUPABASE_SERVICE_ROLE_KEY=YOUR_CLOTHING_SERVICE_ROLE_KEY
```

Use the P Retail Clothing Supabase project's Project URL and service-role/secret key. The service key is only used inside the Vercel API route; it must never be prefixed with `VITE_`, placed in browser code, committed to Git, or shared in chat.

The existing central variables and Organization 1 variables remain unchanged:

```env
VITE_SUPABASE_URL=...                 # Central Super Admin browser URL
VITE_SUPABASE_ANON_KEY=...            # Central Super Admin public/anon key
SUPABASE_URL=...                      # Central Super Admin server URL
SUPABASE_SERVICE_ROLE_KEY=...         # Central Super Admin server-only key
ORG1_SUPABASE_URL=...                 # Existing Electronics database URL
ORG1_SUPABASE_SERVICE_ROLE_KEY=...    # Existing Electronics server-only key
```

Set variables for Development, Preview, and Production environments as needed, then redeploy the Super Admin app. For local testing of Vercel serverless routes, use `vercel dev`; plain `npm run dev` starts Vite only and does not execute the `/api` functions.

## Connected Clothing resources

The read-only API maps the Clothing schema into the Super Admin portal shape for:

- Organization directory / organization detail
- Products and categories
- Inventory (stock totals and reorder thresholds)
- Staff
- Customers and customer purchase summaries
- Suppliers and purchase summaries
- Sales transactions, line items, and payment metadata
- Purchase orders (pending / received / cancelled) and purchase lines
- Reports / summary metrics / dashboard KPIs
- Audit log, stock adjustments, and sales activity

Gross profit in the Clothing report is explicitly marked as an estimate because the current operational transaction line schema does not preserve a historical unit-cost snapshot. It uses the current product cost price and should not be represented as audited historical profit.

## Deploy / verify

1. Confirm the Super Admin central `organizations` table has the active `CL` organization.
2. Confirm the Clothing DB has exactly one active organization named `P Retail Clothing`.
3. Set `ORG2_SUPABASE_URL` and `ORG2_SUPABASE_SERVICE_ROLE_KEY` server-side.
4. Deploy the updated Super Admin project.
5. Sign in as an active Super Admin and open **Organizations → Clothing**.
6. Verify product, inventory, staff, customer, supplier, transaction, purchase, and activity records.
7. Compare record totals against the Clothing Admin app. No data should be written by the Super Admin portal.

## Security and data safety

- Do not change the Clothing database schema or RLS policies for this read-only reporting connection.
- Do not add the Clothing service key to any `VITE_` variable.
- Do not run schema reset, seed, truncate, or cleanup scripts for this integration.
- Do not expose the remote Clothing organization UUID to a client-supplied query parameter; the API resolves and scopes it itself.
- If the remote DB is unavailable, the organization should show as disconnected rather than fabricated/zeroed data.
