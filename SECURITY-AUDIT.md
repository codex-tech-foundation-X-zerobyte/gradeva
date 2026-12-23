# Security audit (22 Dec 2026) and what was done about it

Method: read all code, migrations and edge functions; built the real database from the migrations and attacked it (two schools, strangers, teachers, parents, an owner of another school); fuzzed every function a signed-in user can call with another school's IDs; ran the test suite and `npm audit`. After the fixes below, the same attacks were run again and the new tests keep them from coming back.

## Findings and status

| # | Severity | Finding | Status | Where / how it is checked |
|---|---|---|---|---|
| 1 | Blocker | After a school registered, the thank-you screen crashed to a blank page (a React hook sat after an early `return`). | **Fixed** | `RegisterPage.tsx`; root `ErrorBoundary`; `registerpage.test.tsx` fails without the fix |
| 2 | Blocker | Anyone could write files into any school's payment-proof folder, with no limit, even from the public demo parent login. | **Fixed** | `proofs_insert` policy: own pupil, that pupil's school, school writable, 60 files per pupil. Scenario 95 block 3 |
| 3 | Blocker | Links between school-scoped tables did not check the same school. An owner of any self-registered school could link their own parent login to another school's pupil (needs that pupil's ID) and read the pupil and payments. | **Fixed** | `enforce_same_school` trigger on all 29 links. `tenant_integrity.sql` fails the build for any new unguarded link. Scenario 95 blocks 1, 2 |
| 4 | Blocker | Payment and login edge functions had never been run. | **Partly** | Type-checked with Deno; the webhook, key encryption and admissions function now run in `functions:test` against a faked Paystack. They have still never run against live Supabase and Paystack: do the test-mode pass in `GO-LIVE.md` |
| 5 | Blocker | Legal contact details empty, no lawyer review. | **Owner action** | `npm run preflight` fails until filled in. Only you and a lawyer can do this |
| 6 | Medium | Unlimited schools per account, writable while pending; reserved list had 6 names; `login` and `gradeva-official` accepted. | **Fixed** | `register_school`, `slug_available`; app and database lists compared by a test. Scenario 95 block 4 |
| 7 | Medium | Pupil PINs and entrance PINs were 6 digits. | **Fixed** | 8 digits for new PINs; set the Supabase minimum password length to 8 |
| 8 | Medium | Entrance exam lockout could be raced with parallel guesses. | **Fixed** | `for update` row lock in `entrance_login`. Scenario 95 block 5 |
| 9 | Medium | AI credit was checked before and charged after, so parallel requests overspent. | **Fixed** | `ai_reserve` / `ai_settle` / `ai_release` under a per-school lock. Scenario 95 block 6 |
| 10 | Medium | Schools' Paystack secret keys stored in plain text. | **Fixed** | AES-256-GCM, bound to the school id, key in `SECRETS_ENCRYPTION_KEY`; old rows are encrypted when first read. `functions:test`, `hardening.test.ts` |
| 11 | Medium | Public admissions form: no CAPTCHA, easy to flood. | **Fixed** (needs your Turnstile keys) | The form now goes through the `submit-application` function; the database function is no longer callable from the browser; hourly cap per school. Scenario 95 block 8 |
| 12 | Medium | CSV formula injection in the pupil list (names come from the public form). | **Fixed** | One shared `csvCell` for every export. `hardening.test.ts` |
| 13 | Medium | No Content-Security-Policy. | **Fixed** | `vercel.json` (also HSTS). Check on your live site |
| 14 | Medium | Subaccount name check only compares with a name the owner typed. | **Accepted** | Human approval is the real control; keep subaccounts off until the business is registered |
| 15 | Low | `return_url` accepted any address. | **Fixed** | Same origin only (`safeReturnUrl`) |
| 16 | Low | Any signed-in user could call the subaccount bank list. | **Fixed** | Proprietors and platform team only |
| 17 | Low | Edge functions swallowed errors; webhook compared signatures in non-constant time; supabase-js loaded from esm.sh at runtime. | **Fixed** | `logError`, `safeEqual`, pinned `npm:@supabase/supabase-js@2.120.0` |
| 18 | Low | Two online payments started at the same moment could both pass the balance check. | **Fixed** | `reserve_online_payment` under a lock. Scenario 95 block 7 |
| 19 | Low | Refunds of payments made through Gradeva's Paystack account used the wrong key. | **Fixed** | `paystack-refund` |
| 20 | Low | Offline copy of class lists stayed on the device until the Log out button was used. | **Fixed** | Cleared whenever the session ends (`SIGNED_OUT`) |
| 21 | Low | Anyone could pre-register a parent's or pupil's predictable login address, stopping the school creating the real login. | **Fixed** (set `login_domain` once) | `block_login_domain` trigger. Scenario 95 block 9 |
| 22 | Low | `create-login` did not validate its inputs and could leave an account without a membership. | **Fixed** | Validation, rollback, `app_metadata` flag |
| 23 | Low | A payment in a currency other than naira would have been accepted. | **Fixed** | `settle()`; `functions:test` |
| 24 | Low | `GO-LIVE.md` mentioned a `LAWYER_REVIEWED` constant and a font step that do not exist. | **Fixed** | Replaced by `npm run preflight` |

## Still open (cannot be fixed in code)
- The Supabase dashboard settings, Paystack webhooks and Vercel domain items in `GO-LIVE.md`.
- Running the payment flow once in Paystack **test mode** with two test schools.
- Staff logins use the person's real email or phone, so a stranger who signs up with that email first can stop the school adding them. The school sees "already has an account".
- An attacker who knows an entrance exam number can lock that candidate out for 10 minutes by guessing. The invigilator can reissue the PIN.
- Anything about the live infrastructure was out of reach: this was a code and database audit, not a penetration test of your running site.
