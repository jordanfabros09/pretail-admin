# Supabase setup guide (beginner friendly)

You will: create a project → run the SQL → create your admin login → tell the app how to connect.
Total time: about 15 minutes. Supabase's free plan is enough.

## 1. Create the project
1. Go to https://supabase.com and sign in (GitHub login is easiest).
2. Click **New project**. Pick an organization, name it `pretail-admin`, choose a **strong database password**
   (save it in a password manager) and the region closest to you, then **Create new project**.
3. Wait 1–2 minutes until the dashboard finishes setting up.

## 2. Create the database
1. In the left menu open **SQL Editor** → **New query**.
2. Open the file `supabase/setup_all.sql` from this project, copy everything, paste it in, and click **Run**.
   You should see "Success. No rows returned."
   (This file is the 12 files in `supabase/migrations/` joined together, in order. Run it only once.
   If you get "already exists" errors, you already ran it.)

   **Already ran an earlier version?** Don't re-run `setup_all.sql`. Run only the upgrade files you are missing, in order:
   `supabase/upgrade_stage3.sql` (two-factor enforcement + photo storage), then
   `supabase/upgrade_stage4.sql` (CSV product import + per-organization customers), then
   `supabase/upgrade_stage5.sql` (staff assignment + customer/transaction KPIs), then
   `supabase/upgrade_stage6.sql` (dashboard and report functions), then
   `supabase/upgrade_stage7.sql` (tamper-evident audit log, audit reviews, validated settings), then
   `supabase/upgrade_stage8.sql` (final permission tidy-up).
   The Stage 7 upgrade also chains your existing audit entries, so run it once and don't repeat it.

What it creates: 11 tables, photo storage, the security rules (RLS), the audit trail, the sale/stock functions, report
functions, the three organizations (Electronics, Clothing, Furniture) and default settings.

## 3. Lock down sign-ups (important)
**Authentication → Sign In / Providers** (or "Providers" → Email):
- Turn **OFF "Allow new users to sign up"**. Only you will create accounts, so strangers cannot register.
- Keep **"Confirm email"** ON for production. (When you add a user yourself in step 4 you tick *Auto Confirm*.)
- Under **Password** set the minimum length to at least 12 (and turn on leaked-password protection if your plan has it).

## 4. Create YOUR Super Admin
1. **Authentication → Users → Add user → Create new user.** Enter your email and a strong password,
   tick **Auto Confirm User**, and create it.
2. Open `supabase/bootstrap_super_admin.sql`. Change the email and name to yours, paste into the SQL Editor, **Run**.
   You should see: `Done: you@example.com is now the Super Admin.`

Nobody else can become Super Admin: roles live in a separate table that only a Super Admin can edit, and the
database refuses to let anyone change their own role.

## 5. (Optional) Load sample data
For development only, paste `supabase/seed.sql` into the SQL Editor and run it. It adds demo staff, 17 products,
12 customers and about 260 sales across 8 months, so the dashboard and reports have something to show.
Never run it on a real production database. To start over with a clean database, create a new Supabase project.

## 6. Verify the security rules
Paste `supabase/tests/security_tests.sql` into the SQL Editor and run it. In the **Messages/Results** panel you
should see about 89 lines starting with `PASS` and finally `ALL TESTS PASSED`. The test creates temporary users and
rolls everything back, so it never changes your data.

## 6a. Health check (any time)
Run `supabase/health_check.sql` in the SQL Editor. It changes nothing and lists PASS / WARN / FAIL for 13 safety checks
(Row Level Security on, visitors locked out, audit chain intact, Super Admins have 2FA, no sample data left…).

## 6b. Authentication settings for the app (Authentication → URL Configuration)
- **Site URL:** `http://localhost:5173` while developing (change to your Vercel address when you deploy).
- **Redirect URLs:** add `http://localhost:5173/reset-password` (and later `https://YOUR-APP.vercel.app/reset-password`).
  Without this, the "Forgot password?" email link will not open the reset page.
- **Sign In / Providers → Email:** turn on **Secure password change** (asks for an email code when changing a password
  from a long-lived session; the app handles this prompt).
- **Multi-Factor:** TOTP (authenticator app) is on by default. No action needed.
- The built-in email sender is limited to a few emails per hour. For real use add your own SMTP under **Authentication → SMTP**.

## 6c. Deploy the staff-admin function (needed for "Add staff member" and "Deactivate")
Creating accounts and blocking sign-in need Supabase's secret key, which must never be in the browser. A small
server-side **Edge Function** (`supabase/functions/staff-admin`) does it. It first checks that the caller is a Super Admin.

In a terminal inside the project folder (you need Node.js, already installed):
```
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF        # the short id in your Supabase URL
npx supabase secrets set SITE_URL=http://localhost:5173  # your app's address (use the Vercel address after deploying)
npx supabase functions deploy staff-admin
```
- `SUPABASE_URL`, the anon key and the service key are added to the function automatically. You set only `SITE_URL`.
- When you deploy to Vercel, run the `secrets set` line again with your real address.
- The invitation email link opens `/reset-password`, so that URL must be in **Authentication → URL Configuration → Redirect URLs** (step 6b).
- Without this step the rest of the app works; only *Add staff member* and *Deactivate/Reactivate* will say the staff service isn't reachable.

## 7. Connect the app
1. **Project Settings → API** (or "API Keys"). Copy:
   - **Project URL**
   - the **anon / publishable** key
2. In the project folder, copy `.env.example` to a new file named `.env` and fill it in:
   ```
   VITE_SUPABASE_URL=https://xxxxxxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJ...your public key...
   ```
3. Restart `npm run dev`.

> **Never** put the `service_role` / secret key in `.env` or anywhere in this project. It bypasses all security.
> The public anon key is safe in the browser because Row Level Security decides what each person can see.

## How the security works (plain English)
| Rule | How it is enforced |
|---|---|
| Not signed in → nothing | The `anon` role has no permissions on any table or function. |
| Signed in but not Super Admin → nothing | Every table's policy requires `is_super_admin()`. People can read/edit only their own profile (name, phone, photo). |
| Nobody promotes themselves | Only a Super Admin can write `user_roles`; a trigger also blocks changing your own role and removing the last Super Admin. |
| Stock always has a history | Stock can only change through `adjust_stock()`, `record_sale()` or `set_transaction_status()`. Direct edits are rejected. |
| A sale and its stock update succeed or fail together | `record_sale()` is one database transaction; prices are read from the database, never from the browser. |
| History cannot be rewritten | Transactions, items, stock movements and audit logs have no update/delete permissions, and triggers block it even for admin SQL. |
| 2FA can't be bypassed | Once you enrol an authenticator app, the database only treats a session as Super Admin after the 6-digit step. A stolen password alone sees nothing. |
| Everything important is logged | Triggers record who changed organizations, products, staff, roles, customers and settings, with before/after values, IP and browser. |

## Table overview
`organizations`, `profiles` (one per Auth user), `user_roles`, `categories`, `products`, `inventory_movements`,
`customers`, `transactions`, `transaction_items`, `activity_logs`, `system_settings`.
Read-only **views** for screens: `v_organizations`, `v_products`, `v_staff`, `v_customers`, `v_transactions`.
**Functions** for the app: `record_sale`, `adjust_stock`, `set_transaction_status`, `record_login`, `log_activity`,
and reports `dashboard_summary`, `monthly_sales`, `sales_by_organization`, `hourly_transactions`, `top_products`,
`inventory_by_organization`.

## Troubleshooting
| Message | Fix |
|---|---|
| `type "app_role" already exists` | You ran the setup twice. Nothing to do, or start a fresh project. |
| `No Auth user found for …` | Create the user first (step 4.1) and use the exact same email in the script. |
| `Run bootstrap_super_admin.sql first` | Do step 4 before the seed. |
| `permission denied` / empty tables in the app | You are not signed in as the Super Admin. Re-check step 4. |
| `new row violates row-level security policy` | The signed-in user is not a Super Admin, or is deactivated. |
| `Stock quantity can only be changed with adjust_stock()` | Expected. Use the "Update stock" action, never edit stock directly. |
| `relation "extensions.…" does not exist` | Enable the `pg_trgm` extension under **Database → Extensions**, then re-run. |

| Login says "Incorrect email or password" for the right password | The user was created with *Auto Confirm* off, or the password was changed. Reset it in Authentication → Users. |
| "This account does not have Super Admin access" | Run `bootstrap_super_admin.sql` for that email. |
| Reset-password email link shows "invalid or expired" | Add the `/reset-password` URL to **Redirect URLs** (step 6b); links are single-use. |
| Locked out after enabling 2FA | Authentication → Users → open your user → delete the factor, then sign in with just your password. |
| Photo upload fails | Run `upgrade_stage3.sql` (it creates the `avatars` storage bucket). Photos must be PNG/JPG/WebP and ≤ 2 MB. |
| "Could not find the function public.import_products" / "org_customers" | Run `supabase/upgrade_stage4.sql`. |
| CSV import says "Row 7: the SKU … already exists" | SKUs must be unique across the whole company. Nothing was imported; fix that row and try again. |
| "Stock cannot go below zero" | You tried to remove more units than are in stock. |
| "Couldn't reach the staff service" | The Edge Function isn't deployed yet (step 6c), or `npx supabase link` points at another project. |
| Invitation email never arrives | Supabase's built-in sender is limited to a few emails per hour. Add your own SMTP (Authentication → SMTP). |
| "A user with that email already exists" | That email already has an account (even a deactivated one). Reactivate it instead. |
| Invited person's link says expired | Invitation links are single-use and expire. Delete the user in Authentication → Users and invite again. |
| "A Super Admin account can't be deactivated here" | By design. Super Admin accounts are managed only inside Supabase. |
| Dashboard cards say "Couldn't load data" | Run `supabase/upgrade_stage6.sql`. Each card loads separately, so one failing card doesn't stop the others. |
| "Unknown time zone" on the dashboard | Your browser reported a time-zone name the database doesn't know. Tell me which one and I'll add a fallback. |
| Report numbers look different from what I expect | "Net sales" counts only **completed** sales. Pending, refunded and cancelled sales are shown separately. Dates use whole days. |
| Settings won't save: "Unknown setting" / "must be …" | The database checks every setting. Use the values offered in the form; the message says which rule was broken. |
| Activity Logs shows "Couldn't load data" | Run `supabase/upgrade_stage7.sql` (adds the audit view and review tables). |
| "Integrity check failed" / "Mismatch found at entry #N" | An audit entry was changed after it was written (or the upgrade was run twice). Export the log, then investigate who has database owner access. Normal use of the app can never cause this. |
| The dashboard "today" looks wrong | Your company time zone is set in **System Settings → System Preferences** (the starting value from the design is America/Chicago). Change it to yours. |
| I don't see failed sign-in attempts in the audit log | Failed passwords are handled by Supabase itself. See them in the Supabase dashboard under **Logs → Auth**. The audit log records successful sign-ins and everything done inside the app. |
| No email arrives for alerts or the weekly summary | By design for now: alerts appear in the bell menu; email delivery needs an email service that this version doesn't include. |
