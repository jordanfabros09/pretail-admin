# Organization 1 secure backend setup

The Organization 1 operational API is read-only. It validates the signed-in Super Admin against the **Super Admin Supabase project**, then reads only the fixed Organization 1 record:

- Organization: `P Retail Co. - Electronics`
- Organization ID: `11111111-1111-4111-8111-111111111111`

No Organization 1 service-role credential is sent to the browser. Do not add either service-role key to a `VITE_` variable.

## Vercel environment variables

Add these under **Project → Settings → Environment Variables** for Development, Preview, and Production as appropriate:

| Variable | Value |
|---|---|
| `SUPABASE_URL` | Super Admin Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Super Admin project's service-role key |
| `ORG1_SUPABASE_URL` | Organization 1 Supabase project URL |
| `ORG1_SUPABASE_SERVICE_ROLE_KEY` | Organization 1 project's service-role key |

The existing frontend variables remain unchanged:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

The API requires the authenticated Super Admin to have an active `profiles` record and a `user_roles` record with role `super_admin`. It does not modify OTP/MFA settings or authentication code.

## Local development

Copy `.env.example` to `.env` and fill in the four server variables and the two public frontend variables. Keep `.env` out of Git. To test the Vercel serverless API locally, run `vercel dev` (plain `vite` does not execute the `/api` functions).

## API

The endpoint is `GET /api/org1/:resource`. It accepts a Super Admin bearer token and supports read-only resources: `organizations`, `categories`, `products`, `inventory`, `transactions`, `customers`, `suppliers`, `staff`, and `reports`. Dashboard resources also include `overview`, `transaction-kpis`, `customer-kpis`, and `dashboard-transactions`.

List endpoints accept `page`, `limit`, and applicable filters such as `search`, `status`, `role`, `lifecycle`, `stock`, `from`, and `to`. The staff endpoint is read-only and returns a normalized staff directory; account provisioning and Super Admin roles remain in the Super Admin identity system. All database queries are constrained to the fixed Organization 1 ID.

## Security notes

- Keep service-role keys server-side only.
- Do not grant anonymous access to operational tables to make the API work.
- The endpoint is deliberately GET-only; write operations are not exposed.
- Review any existing public `anon` policies on fact tables separately. Those policies are not needed by this server API.
