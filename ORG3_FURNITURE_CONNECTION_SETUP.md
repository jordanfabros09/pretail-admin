# Organization 3 (Furniture) — Direct Supabase Connection

Furniture is a separate Supabase project (PostgreSQL 17.12, Supabase Auth and Storage confirmed). The Super Admin reads its operational data through `/api/org3/[resource].js`. This is a server-side, read-only connection.

## Server environment variables

Add these to the existing Super Admin Vercel project (Settings → Environment Variables):

```env
ORG3_SUPABASE_URL=https://YOUR_FURNITURE_PROJECT.supabase.co
ORG3_SUPABASE_SERVICE_ROLE_KEY=YOUR_FURNITURE_SERVICE_ROLE_KEY
```

Use the Furniture project's Project URL and service-role key. These values are server-only. Do not prefix them with `VITE_`, put them in browser code, or share them. Do not change the existing central, Electronics (`ORG1_*`), or Clothing (`ORG2_*`) variables. Remove obsolete `ORG3_API_URL` / `ORG3_API_TOKEN` settings after confirming this deployment is active; they belonged to the former PHP/MySQL bridge and are no longer used.

## Furniture department structure

The Furniture project contains a single operational dataset with four membership departments in `public.organizations`: Retail (`retail`), Manufacturing (`manufacturing`), Delivery & Logistics (`logistics`), and Company Owner (`company-owner`). The central Super Admin directory still exposes one canonical Furniture organization (`FU`). Department UUIDs remain server-side. Business tables such as `products`, `orders`, `suppliers`, and `deliveries` do not carry an `org_id`; therefore the adapter reads the business tables from this separate Furniture project and uses `org_members` to normalize staff department membership. It does not pretend that those tables are row-scoped by department.

## Connected resources

- Organization and directory: canonical Super Admin Furniture organization, with department labels.
- Retail: products, categories, customers (from customer profiles), orders, order items and payment transactions.
- Inventory: finished-product stock, a dedicated inventory-movement tab, and activity history. Product identifiers are displayed separately from the product slug because the schema has no SKU column. Inventory value uses current selling prices because the Furniture product schema does not contain cost price.
- Purchasing: suppliers, raw materials, purchase orders and purchase-order items. Purchases represent raw-material procurement.
- Manufacturing: production orders, a production-material requirements tab, material stock and quality checks. Raw-material quantities retain their recorded unit (for example, kg or pieces); different units are not added together in summary KPIs.
- Logistics: deliveries, delivery events, dedicated Drivers and Vehicles tabs, and driver/fleet details on each delivery.
- Governance: staff memberships and audit events.

Delivered orders are normalized to `completed` for the common Super Admin sales chart; `pending`, `confirmed`, `processing`, and `shipped` are grouped in the common Pending bucket. Original Furniture order stages remain visible through `display_status` / `raw_status`. A refunded payment is represented as Refunded and excluded from completed sales totals. Actual payment status values remain `pending`, `paid`, `failed`, or `refunded`.

## Deployment

1. Confirm the central Super Admin `organizations` table has an active row with `short_code = FU`.
2. Add `ORG3_SUPABASE_URL` and `ORG3_SUPABASE_SERVICE_ROLE_KEY` to Vercel Production (and Preview / Development if needed).
3. Deploy the Super Admin code containing `api/org3/[resource].js`.
4. Sign in as a Super Admin and open Organizations → Furniture.
5. Compare products, orders, inventory, manufacturing orders, purchase orders, deliveries, and quality checks with the Furniture application.

For local Vercel API route testing, use `vercel dev`; plain `npm run dev` runs Vite only.

## Security and data safety

- Super Admin requests are authenticated against the central Super Admin project and require an active `super_admin` role.
- The Furniture service-role key is only read by the serverless route. It is never returned to the browser.
- The route accepts GET requests only and performs SELECT operations only.
- No Furniture schema, RLS policy, or row is changed by this integration.
- Do not run reset, seed, truncate, or migration scripts as part of this integration.
- Department IDs from the Furniture project are never returned to the browser.

## Important limitations

- The Furniture schema has no product cost price, so gross profit is not calculated and inventory valuation is labeled as selling-price value.
- `profiles` has no email column, so customer and staff emails are not displayed.
- Customer segmentation / VIP status is not stored.
- Staff last-login timestamps are not stored in the supplied profiles schema.
- The read-only Super Admin cannot fulfil orders, alter production plans, move inventory, schedule deliveries, or edit quality checks; those actions remain in the Furniture application.
