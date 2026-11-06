# Troubleshooting

Find your symptom, try the fix. If it isn't here, open the browser console (F12 → Console) and look for the first red message.

## Installing and running
| Symptom | Fix |
|---|---|
| `npm: command not found` | Install Node.js (version 20.19+ or 22.12+) from nodejs.org, then restart VS Code. |
| `npm install` fails or the build says "Node.js version … required" | Your Node is too old. Run `node --version`; upgrade to 22. (`nvm use` works if you use nvm; the repo has an `.nvmrc`.) |
| Blank white page in development | Open the console. Most often `.env` is missing or has a typo. Restart `npm run dev` after editing `.env`. |
| Login page says "Supabase isn't connected" | Copy `.env.example` to `.env`, fill in both values, restart. |
| Port 5173 already in use | Close the other terminal running the app, or run `npm run dev -- --port 5174`. |
| Changes to `.env` do nothing | Vite reads `.env` only at start. Stop and restart `npm run dev`. On Vercel, **Redeploy** after changing variables. |

## Signing in
| Symptom | Fix |
|---|---|
| "Incorrect email or password" with the right password | The user wasn't created with *Auto Confirm*, or the password was changed. Reset it in Supabase → Authentication → Users. |
| "This account does not have Super Admin access" | Run `supabase/bootstrap_super_admin.sql` for that email. Only Super Admins can use the portal. |
| "Too many attempts" | Supabase rate-limits sign-ins. Wait a few minutes. |
| Asked for a 2FA code but lost the phone | Supabase → Authentication → Users → your user → delete the factor, then sign in with your password only. |
| Reset-password / invitation link says expired | Links are single-use and short-lived. Request a new one. Make sure `/reset-password` is in **Redirect URLs**. |
| Signed out unexpectedly | The inactivity timeout (Settings → Security → Session timeout). |
| Emails never arrive | Supabase's built-in sender allows only a few emails per hour. Add your own SMTP under Authentication → SMTP. Check spam. |

## Data and permissions
| Symptom | Fix |
|---|---|
| Cards say "Couldn't load data" | A database upgrade file is missing. Run any `upgrade_stageN.sql` you haven't (in order), or re-check `setup_all.sql` ran fully. |
| "permission denied" / empty everywhere after login | You're not the Super Admin, or 2FA is enrolled but this session hasn't passed the code step. Sign out and in again. |
| "Stock quantity can only be changed with adjust_stock()" | Expected. Use **Inventory → Update stock**. |
| "Not enough stock for …" | Someone sold it first or the quantity is too high. Reload and retry. |
| CSV import: "Row N: the SKU … already exists" | SKUs must be unique company-wide. Nothing was imported; fix that row. |
| "Integrity check failed" / "Mismatch found at entry #N" | An audit entry was altered after being written. Export the log, then find out who has database-owner access. |
| Dashboard "today" or hours look wrong | Set your time zone in Settings → System Preferences. |
| Numbers differ from expectations | *Net sales* counts **completed** sales only; pending/refunded/cancelled are separate. Date ranges are whole days. |

## Staff accounts (Edge Function)
| Symptom | Fix |
|---|---|
| "Couldn't reach the staff service" | Deploy it: `npx supabase functions deploy staff-admin` (see `SUPABASE_SETUP.md` 6c). Confirm `supabase link` points to the right project. |
| Invitation link opens the wrong website | Update the secret: `npx supabase secrets set SITE_URL=https://your-live-address`. |
| "A user with that email already exists" | That email has an account (maybe deactivated). Reactivate instead. |

## Uploads, printing, exports
| Symptom | Fix |
|---|---|
| Photo/logo upload fails | Run `upgrade_stage3.sql` (creates the storage buckets). Files must be PNG/JPG/WebP ≤ 2 MB. |
| CSV shows `'=…` in a cell | Intentional: cells starting with `=`, `+`, `-`, `@` are neutralised so spreadsheets can't run them as formulas. |
| Print/PDF shows the whole page | Use the **Print / PDF** button on the report (or **Print receipt**), not the browser's own print menu. Choose "Save as PDF" as the printer. |
| Excel garbles accents | Open the CSV via Excel's *Data → From Text/CSV* and choose UTF-8. |

## Deployment (Vercel)
| Symptom | Fix |
|---|---|
| Live site shows "Supabase isn't connected" | Environment variables missing on Vercel, or you didn't redeploy after adding them. |
| 404 when refreshing a page like `/products` | `vercel.json` (with the rewrite) must be in the project root and committed. |
| Console: "Content Security Policy" blocked something | Add that address to the matching rule in `vercel.json` and redeploy (e.g. a Supabase custom domain). |
| Build fails on Vercel but works locally | Vercel's Node version: Project Settings → General → Node.js Version → 22.x. |
| Works on `localhost`, login redirect fails on live | Supabase → Authentication → URL Configuration: set **Site URL** and **Redirect URLs** to the live address. |

## Still stuck?
Run `supabase/health_check.sql` (it explains many database problems), then `npm test` locally. Note the exact message and the screen it happened on.
