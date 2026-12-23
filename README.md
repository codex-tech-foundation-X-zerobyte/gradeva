# Gradeva

School management for small private schools. Each school gets its own link (`school.yourdomain`),
every office gets its own workspace, and parents and students log in on their phones (PWA).

This is the **foundation, setup wizard, platform admin, students and parents, fees and payments, and results and report cards slice**: database and security rules, school links, login for staff, parents,
students and the super admin, school registration, and the workspace shell. The feature screens
(students, fees, results, attendance, notifications, admin) are built on top of this next.

## Run it

Needs Node 22.12 or newer. The Supabase CLI (v3) is installed with `npm install`; run it with `npx supabase`.

1. Create a Supabase project, then link it: `npx supabase login` and `npx supabase link --project-ref YOUR-REF`.
2. Apply the database: `npm run db:push` (runs the files in `supabase/migrations/` in order).
3. Deploy the login function: `npm run functions:deploy`, then `npx supabase secrets set LOGIN_DOMAIN=login.yourdomain.com`.
4. `cp .env.example .env` and fill in the Supabase URL and anon key.
5. `npm run dev`. The landing page opens first. Register a school at `/register`, then open it at `http://<slug>.localhost:5173/staff` (the apps are `/staff`, `/parent`, `/student`; the platform admin is `/admin` on the main address). On a `*.vercel.app` address use `/staff?school=<slug>` instead.
6. Make yourself the super admin: in Supabase go to Authentication > Users > Add user (tick "Auto Confirm User"),
   then run `supabase/make_super_admin.sql` in the SQL editor with your email in it.
7. Log in at `/admin` on the platform site (the root domain, not a school link).

Local database (needs Docker): `npm run db:start`, then `npm run db:reset` to rebuild it from the migrations.

Checks: `npm test` (school-link and login-address rules), `npm run typecheck`, `npm run build`.

## How the main ideas work

- **School links.** The school comes from the address (`sample.yourdomain`). Point a wildcard DNS record
  (`*.yourdomain`) at the host (Cloudflare Pages works). Every table carries `school_id`.
- **Role separation is in the database.** Row Level Security stops a teacher reading fees, a bursar editing
  scores, or one school seeing another. The screens only hide buttons; the rules are in the SQL.
- **Parents and students have no email.** Each gets a private login address built from their phone number or
  admission number (`src/lib/identity.ts`). They never see it. Set `VITE_LOGIN_DOMAIN` to a domain you own.
  The accounts are created by the school (a server function is the next slice).
- **Read-only after the trial.** `school_writable()` blocks writes once a trial has ended; nothing is deleted.
- **Plans are rows in `plans`.** Only the super admin can edit them, and the landing page can read them.

## Fees and payments (how it works)

- Fees are set per section for the current session and term (setup wizard, or the bursar's Fee structure page).
- A pupil's balance = required fees for their section minus **confirmed** payments this term. Waiting and reversed payments never count.
- Payments can only change through database functions (`record_payment`, `submit_payment_proof`, `confirm_payment`,
  `reverse_payment`). Amounts are never edited; a mistake is reversed with a recorded reason and recorded again.
- Parents pay by bank transfer and upload a photo or PDF of the proof (private storage, 2 MB). The bursar views it, checks the
  bank statement, and confirms, which issues the numbered receipt. Cash and POS are recorded by the bursar and get a receipt at once.
- Reminders and receipts open WhatsApp with the message filled in (wa.me links). Nothing is sent automatically yet.

## Results and report cards (how it works)

- A teacher enters CA and exam scores for their own class and subject (the database enforces this, and that scores cannot go
  above the school's limits). Totals, grades and positions update as they type. Saving a draft and submitting are separate.
- The principal approves each class and subject, or sends it back with a note. Approved scores are locked; changing one later
  needs a recorded reason.
- Results are released class by class. Parents and students never read the scores table: they call `report_card()`, which
  applies the release rule and the optional "hold results for unpaid fees" setting, and works out class positions.
- Teachers write a comment per pupil; the principal adds one. The report card shows both.
- Printing uses the browser ("Print or save as PDF"). A generated PDF file is not built.

## Known gaps and decisions to make

- Attendance is not on the report card yet (attendance comes next). Only the current term can be viewed; past terms are not listed yet.
- There is no screen for the principal to correct an approved score yet (the database already requires a reason).

- Lists load up to 1000 payments and pupils at once (the API default). Fine for small schools; add paging before schools grow past that.
- No online payment, instalment plans or sibling discounts yet. Payment settings and discounts screens are not built.
- The `create-login` function (Deno) has not been run here. Test it against your Supabase project before relying on it.
- The wizard imports pupils from CSV (Excel: Save as CSV). Direct .xlsx import is not built.
- Platform admin pages built: Overview, Schools, Approvals, Plans and billing (editable by the super admin), Trials, Audit log.
  Not built yet: Support tickets, Analytics, Announcements, Platform settings, invoices and payment records (Mark paid just
  activates the school on its plan; it does not record a payment).
- A school's 30-day trial starts once it is approved AND its owner has finished setup..
- Student PINs are short secrets: enforce a minimum length, keep Supabase auth rate limits on, and let teachers reset PINs.
- Per-school PWA name and icon need a small server route for the manifest. The static manifest uses the Gradeva icon.
- Legal pages are placeholders until a lawyer writes them. Children's data falls under Nigerian data protection law.
- Online payments are not included (manual recording first, as planned).

## Deploying on Vercel

Set these environment variables in the Vercel project: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_ROOT_DOMAIN` (your domain, for school links like `school.yourdomain.com`), `VITE_LOGIN_DOMAIN`.
For school links on their own subdomain, add your custom domain to Vercel (Vercel nameservers) and a wildcard `*.yourdomain.com`. On a plain `*.vercel.app` address wildcards are not possible, so use `/staff?school=slug`.

## Paystack setup

1. Run the new migrations (`20261118100000_paystack.sql`, `..100100_corrections.sql`, `..100200_past_terms.sql`, `20261119100000_refunds_and_checks.sql`, `20261119100100_messages_and_partial_refunds.sql`, `..100200_register_idempotent.sql`, `..100300_search_schools.sql`).
2. Deploy the functions: `supabase functions deploy paystack-keys paystack-pay billing-pay paystack-verify paystack-refund` and `supabase functions deploy paystack-webhook --no-verify-jwt`.
3. Gradeva's own billing: `supabase secrets set PLATFORM_PAYSTACK_SECRET=sk_live_...` (your Paystack secret key). In your Paystack dashboard, Settings, API Keys and Webhooks, set the webhook to `https://<project>.supabase.co/functions/v1/paystack-webhook`. Use test keys first.
4. Each school pastes its own Paystack keys in Payment settings and sets the same webhook address in its own Paystack account. Their secret key is stored only on the server.
5. Money from parents goes straight to the school's Paystack account. Money from schools goes to yours.


## Demo school (read-only)

The landing page has an "Open the demo school" button. It opens `demo.<your domain>` (or `/?school=demo` on `*.vercel.app`) where a visitor picks Proprietor, Principal, Bursar, Teacher or Parent and looks around with sample data.

Set it up once, after `npm run db:push`:

1. Choose a password of at least 12 characters. It is public on purpose: the demo school is permanently read-only and holds sample data only. The database enforces this (status `readonly` and `is_demo`, which its own users cannot change).
2. Put the same password in Vercel as `VITE_DEMO_PASSWORD` (and `VITE_DEMO_EMAIL_DOMAIN` if you want a domain other than `demo.gradeva.app`), then redeploy.
3. On your own computer, with the service key (Supabase, Settings, API. Never put it in Vercel or the app):
   `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... DEMO_PASSWORD='...' npm run demo:seed`
4. Run step 3 again any time to refresh the sample data to the current term.

## Security checks (run before every release)
- `npm run db:test` builds a throwaway Postgres from the migrations and runs every scenario, including `95_hardening.sql` (attacks on each audit fix) and `tenant_integrity.sql` (a table that links to another school-scoped table without a same-school guard fails the build).
- `npm run db:check` runs the function-permission test and the tenant-integrity test against your real database.
- `npm run functions:check` type-checks every edge function with Deno. `npm run functions:test` runs the real payment, key and admissions handlers against a faked Paystack and database.
- `npm run preflight` lists what is not ready for launch. `SECURITY-AUDIT.md` has the audit this all came from.

## Checking function permissions

`npm run db:check` (with `DB_URL` set to your database connection string) fails if a visitor who is not signed in can run anything beyond the three public lookups, or if a signed-in user can run an internal function. Run it after every `db push`.
After a migration that runs `create extension`, grant the extension's functions to `authenticated` yourself: new functions no longer run for everyone by default.
