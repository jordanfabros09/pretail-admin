# Deploying to Vercel (step by step)

You need free accounts at **GitHub**, **Vercel** and **Supabase**, and **Node.js 20.19+ or 22.12+** on your computer
(check with `node --version`; install from https://nodejs.org if older).

> **Use two Supabase projects.** One for trying things (`pretail-dev`, where you can load sample data) and one for real
> use (`pretail-prod`). Never load sample data into the real one.

## 1. Prepare the production Supabase project
Follow `SUPABASE_SETUP.md` steps 1–4 and 6b–6c on the **production** project, then:
1. Run `supabase/health_check.sql` in the SQL Editor. Fix every **FAIL**; read every **WARN** (a WARN about 2FA means
   you still need to turn it on in Profile after your first login).
2. Run `supabase/tests/security_tests.sql`. It must end with `ALL TESTS PASSED`.
3. Do **not** run `seed.sql` on production.

## 2. Check the production build on your computer
```
npm install
npm test            # all tests should pass
npm run lint        # should report no errors
npm run build       # creates the "dist" folder
npm run preview     # opens a local copy of the production build (http://localhost:4173)
```
Open it, sign in with your production `.env`, and click through a few screens.

## 3. Put the code on GitHub
1. Create a new **private** repository on github.com (no README).
2. In the project folder:
```
git init
git add .
git commit -m "P Retail admin"
git branch -M main
git remote add origin https://github.com/YOUR-NAME/pretail-admin.git
git push -u origin main
```
`.env` is listed in `.gitignore`, so your keys are **not** uploaded. Check that `.env` does not appear in the GitHub file list.

## 4. Create the Vercel project
1. vercel.com → **Add New… → Project** → import your GitHub repository.
2. Framework Preset: **Vite** (detected automatically). Build command `npm run build`, output directory `dist`.
3. Open **Environment Variables** and add (for *Production* and *Preview*):

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | your production Project URL |
| `VITE_SUPABASE_ANON_KEY` | your production **anon / publishable** key |

   Never add the `service_role` key anywhere in Vercel. The app doesn't need it.
4. Click **Deploy**. When it finishes you get an address like `https://pretail-admin.vercel.app`.

> Vite builds the keys *into* the app, so after changing an environment variable you must **Redeploy** (Deployments → ⋯ → Redeploy).

(No GitHub? Run `npx vercel` in the project folder and answer the prompts; add the two variables in the Vercel dashboard, then `npx vercel --prod`.)

## 5. Tell Supabase your live address
In Supabase → **Authentication → URL Configuration**:
- **Site URL:** `https://YOUR-APP.vercel.app`
- **Redirect URLs:** add `https://YOUR-APP.vercel.app/reset-password` (keep the localhost one for development).

In your terminal (project folder):
```
npx supabase secrets set SITE_URL=https://YOUR-APP.vercel.app
```
This makes staff invitation emails point to the live site. No redeploy of the function is needed.

**Custom domain?** Add it in Vercel (Settings → Domains), then repeat this step with the new address.
If you also give Supabase a custom domain, add it to `connect-src` and `img-src` in `vercel.json`.

## 6. Smoke test the live site (10 minutes)
Work through this list on the live address. Tick each one:
- [ ] The site opens on the login page over `https://`.
- [ ] A wrong password shows "Incorrect email or password."
- [ ] Your Super Admin signs in; the dashboard loads with no red error cards.
- [ ] **Profile → Manage 2FA**: set it up, sign out, sign in again; it asks for the code.
- [ ] **Products → Add product**; it appears in the list; **Inventory** shows it with its starting stock.
- [ ] **Transactions → Record sale** for that product; stock goes down by the quantity sold; the sale shows in Transactions.
- [ ] Refund that sale; stock goes back up; the refund appears in **Activity Logs** marked *Needs review*.
- [ ] **Activity Logs → Retention policy → Verify integrity now** says the chain is intact.
- [ ] **Reports**: switch report type, change the period, click **Excel (CSV)**; the file downloads and opens.
- [ ] **Users & Staff → Add staff member** (use a real email of yours): the invitation email arrives and its link opens the live site.
- [ ] **Forgot password** on the login page: the email arrives and the link opens `/reset-password` on the live site.
- [ ] Open the live site on your phone: the menu button appears and tables scroll sideways.
- [ ] Prove the database is locked: in a terminal run
  `curl "YOUR-SUPABASE-URL/rest/v1/products?select=*" -H "apikey: YOUR-ANON-KEY"`
  It must answer **permission denied** (or an empty list), never your data.

## 7. Day-to-day
- **Update the app:** change code → `git push` → Vercel redeploys automatically. Bad release? Vercel → Deployments → pick the previous one → **Promote to Production** (instant rollback).
- **Change the database:** add a new numbered file in `supabase/migrations/` and run it in the SQL Editor on dev first, then production. Never edit old migration files.
- **Backups:** Supabase's free plan does not keep backups. Either upgrade (daily backups) or periodically use **Database → Backups / `pg_dump`**, and keep **Export audit log** CSVs.
- **Keys:** the anon key is public by design. If you ever exposed the `service_role` key, rotate it in Supabase immediately (Project Settings → API).
- **Health:** re-run `supabase/health_check.sql` after every database change.

## Security headers
`vercel.json` adds HTTPS-only (HSTS), no framing, no MIME sniffing, and a Content-Security-Policy that only allows your own
files, Google Fonts, and `*.supabase.co`. If you add a new outside service and the browser console shows a
"Content Security Policy" error, add that address to the matching rule in `vercel.json` and redeploy.

## Dashboard performance v3

For the cache-backed dashboard and compact per-organization summary endpoints, follow [PERFORMANCE_V3_SETUP.md](./PERFORMANCE_V3_SETUP.md). The cache migration must be run only in the central Super Admin Supabase project.
