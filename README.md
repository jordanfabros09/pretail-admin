# P Retail Company – Super Admin

A secure, responsive admin web app for a retail company with three organizations (Electronics, Clothing, Furniture),
built from the Figma file *MIDTERM-TERMPROJECT*. **React + Vite + Tailwind CSS** on the front, **Supabase** (PostgreSQL, Auth,
Storage, Edge Functions) behind it, deployable to **Vercel**.

## Quick start (about 20 minutes)
1. Install **Node.js 22.22.2+ (recommended)** and VS Code. The locked development/test dependencies declare newer Node engine requirements than the older 22.16 runtime used in the build workspace.
2. Create the database: follow **[SUPABASE_SETUP.md](SUPABASE_SETUP.md)** (new Supabase project → paste `supabase/setup_all.sql` → create your admin user).
3. Copy `.env.example` to `.env` and paste your Supabase URL and **anon** key.
4. In a terminal in this folder: `npm install` then `npm run dev`, and open http://localhost:5173.
5. Deploy when ready: **[DEPLOYMENT.md](DEPLOYMENT.md)**.

## Guides
| File | Purpose |
|---|---|
| [SUPABASE_SETUP.md](SUPABASE_SETUP.md) | Create/configure Supabase, auth, RLS, storage, the staff Edge Function |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Vercel deployment, live smoke test, backups, rollback |
| [TESTING.md](TESTING.md) | Automated + manual tests, what they prove |
| [TROUBLESHOOTING.md](TROUBLESHOOTING.md) | Symptom → fix, grouped by area |

## Screens (all connected to the database)
Login · Dashboard · Organizations (+ detail with organization analytics) · Products (+ CSV import) · Users & Staff · Customers · Transactions (+ record sale, refund)
· Inventory (+ stock history) · Suppliers · Purchases · Reports (consolidated / sales / inventory, CSV + print) · Activity & audit logs · System settings · Profile (photo, password, 2FA).

The Super Admin interface includes Light, Dark, and System appearance modes. Choose the theme from the top bar or System Settings → Appearance; the preference is saved locally in that browser and does not alter shared organization settings.

## How security works
- **Row Level Security** on every table; signed-out visitors can read nothing; only an active **Super Admin** can read or change company data.
- **Two-factor authentication** is enforced by the database itself once enrolled.
- Roles can't be self-granted; Super Admin is created only inside Supabase. The secret `service_role` key is used **only** inside the `staff-admin` Edge Function, never in the browser.
- Sales and stock changes are single database transactions; prices are read server-side; stock history, transactions and audit logs are append-only.
- The audit log is **tamper-evident** (hash chain) and can be verified from the app.
- Every important change is audited with who, when, from where, and before/after values.

## Commands
| Command | What it does |
|---|---|
| `npm run dev` | Run locally |
| `npm run build` / `npm run preview` | Production build / try it locally |
| `npm test` | 136 automated tests |
| `npm run lint` | Code check |

## Folder structure
```
src/
  pages/        one file per screen (loaded on demand)
  components/   ui/ (buttons, tables, modals, toasts…), layout/ (sidebar, top bar), dialogs and widgets
  context/      AuthContext (sign-in, roles, 2FA), SettingsContext (company currency/date/time zone)
  hooks/        useQuery (loading/error handling), useDebounce, useIdleLogout
  lib/          Supabase client, formatting, CSV, dates, validation helpers
  test/         automated tests (with a pretend Supabase)
supabase/
  migrations/   12 numbered SQL files (the database, step by step)
  setup_all.sql all migrations in one file for the SQL Editor
  upgrade_stageN.sql  only for databases created at an older stage
  functions/staff-admin/  server-side function for creating/deactivating staff
  bootstrap_super_admin.sql · seed.sql (dev sample data) · health_check.sql
  tests/security_tests.sql   89 database security checks
```

## Known limits (by design, stated honestly)
- **Only the Super Admin can sign in.** Managers/staff exist as records and roles; portal access for them isn't built.
- **No email alerts / weekly summary yet** (alerts show in the bell menu); needs an email service.
- English (US) only; currency changes formatting but doesn't convert amounts.
- Failed sign-ins are visible in Supabase's own Auth logs, not the app's audit log.
- Audit chain proves entries weren't altered; a person with full database-owner access could rebuild it — guard owner access and export archives.

## Organization 1 operational data

The Super Admin dashboard reads Organization 1 operational data through a protected Vercel API. Configure the server-only credentials described in [ORG1_BACKEND_SETUP.md](./ORG1_BACKEND_SETUP.md) before deploying. The Organization 1 pages are read-only in this integration; operational changes should continue to be made in the Organization 1 system until write endpoints are implemented and reviewed.


## Organization 2 — P Retail Clothing operational data

The Super Admin portal can now read P Retail Clothing's separate operational Supabase database through the protected, read-only Vercel API in `api/org2/[resource].js`. Configure the server-only `ORG2_SUPABASE_URL` and `ORG2_SUPABASE_SERVICE_ROLE_KEY` variables and redeploy. See [ORG2_CLOTHING_CONNECTION_SETUP.md](./ORG2_CLOTHING_CONNECTION_SETUP.md) for the exact setup and verification steps.

The Clothing Admin remains the system of record for products, inventory, customers, suppliers, purchases, sales, and staff. The Super Admin portal does not write to the Clothing database or copy those records into the central database.


## Organization 3 — Furniture

Furniture uses a separate Supabase project. The portal reads its retail, raw-material purchasing, inventory, manufacturing, quality, and logistics data through the protected, read-only Vercel API in `api/org3/[resource].js`. The organization detail view includes dedicated Materials, Purchases, Manufacturing, Production Materials, Inventory Movements, Deliveries, Delivery Events, Drivers, Vehicles, and Quality tabs. Configure the server-only `ORG3_SUPABASE_URL` and `ORG3_SUPABASE_SERVICE_ROLE_KEY` variables and redeploy. See [ORG3_FURNITURE_CONNECTION_SETUP.md](./ORG3_FURNITURE_CONNECTION_SETUP.md). The Furniture operational application remains the system of record; Super Admin does not write to its database.

## Dashboard performance v3

See [PERFORMANCE_V3_SETUP.md](./PERFORMANCE_V3_SETUP.md) for the central Super Admin cache migration and local verification steps. The v3 dashboard keeps the existing UI and five-year historical chart options while using compact organization summaries and a persistent cache in the central Super Admin database. Do not run the cache migration in tenant databases.
