# Testing guide

## Automated checks (run these before every release)
| Command | What it checks |
|---|---|
| `npm test` | 136 tests: login, route protection, 2FA, every form's validation, sales/stock rules, CSV safety, reports, settings, audit review, the secure staff function, keyboard access in dialogs |
| `npm run lint` | unused code and common mistakes (should show no errors) |
| `npm run build` | the production build compiles |
| `supabase/tests/security_tests.sql` | 89 database checks (run in the Supabase SQL Editor; rolls itself back) |
| `supabase/health_check.sql` | 13 read-only checks of a live database: RLS on, visitors locked out, audit chain intact, etc. |

## What the database tests prove
- Signed-out visitors can read nothing and call nothing.
- A signed-in user who is not a Super Admin sees **zero** rows in every table and is refused by every function.
- Nobody can grant themselves a role; the last Super Admin can't be removed; Super Admin can't be granted from the app.
- Stock can only change through the recorded functions; a failed sale changes nothing; prices come from the database.
- Transactions, stock history and audit logs can't be edited or deleted — and editing an audit entry behind the app's back is **detected**.
- Settings are validated by the database; CSV imports are all-or-nothing.

## Manual test script (15 minutes, after any big change)
1. Sign in as Super Admin → every sidebar item opens without an error card.
2. Sign in as a **non-admin** (invite a test staff member, set their password through the email link) → you must see
   "This account does not have Super Admin access." and no data.
3. In **Settings**, change *Currency* to PHP and save → every screen now shows ₱ (change it back after).
4. In **Settings**, set *Session timeout* to 15 minutes; leave the tab idle → you're signed out with a notice.
5. **Products → Import CSV** with the template, once valid and once with a deliberately bad row → the bad file imports nothing.
6. Resize the browser to phone width on Dashboard, Products, Transactions → no sideways page scroll; tables scroll inside their card.
7. Keyboard only: open **Add product**, press Tab repeatedly → focus stays inside the dialog; Esc closes it and focus returns to the button.

## Writing a new test
Tests live in `src/test/`. They use a pretend Supabase (`fakeSupabase.js`, or a small mock at the top of the file), so they
never touch a real project. Copy an existing test as a starting point.
