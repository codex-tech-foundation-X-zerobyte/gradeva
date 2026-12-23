# Gradeva go-live checklist

Work top to bottom. Do not take real schools until every box is ticked.

## 0. One command that checks the list below
- [ ] `npm run preflight` (add `DB_URL=postgres://...` to check the live database too). It prints what is not ready. Do not launch while it shows a red cross. The Supabase, Paystack and Vercel dashboard items it lists cannot be checked from code, so tick them here by hand.
- [ ] `npm test`, `npm run db:test`, `npm run functions:check` and `npm run functions:test` (the last two need Deno) all pass on your machine.

## 1. Supabase
- [ ] Create the project. Turn email confirmation OFF (Authentication, Providers, Email).
- [ ] Apply the database with `npm run db:push` (runs every migration in order, including the storage buckets).
- [ ] Deploy `create-login` with `npm run functions:deploy`, then the Paystack functions as in the README's Paystack section. Deploy `paystack-webhook` with `--no-verify-jwt`.
- [ ] Set secrets: `PLATFORM_PAYSTACK_SECRET`, `LOGIN_DOMAIN`, `SECRETS_ENCRYPTION_KEY` (make one with `openssl rand -base64 32`, keep a copy somewhere safe: without it the saved Paystack keys cannot be read), `ALLOWED_ORIGIN_SUFFIX` (for example `.yourdomain.com`), and `TURNSTILE_SECRET`.
- [ ] Tell the database your login domain once: `update platform_settings set value = 'login.yourdomain.com' where key = 'login_domain';` (same as `VITE_LOGIN_DOMAIN`). This stops anyone pre-registering a parent's or pupil's login address.
- [ ] Authentication, Providers, Email: minimum password length 8 or more. Authentication, Attack Protection: turn CAPTCHA on (Cloudflare Turnstile) and review the sign-in rate limits.
- [ ] Cloudflare Turnstile: make a free site, put the site key in `VITE_TURNSTILE_SITE_KEY` and the secret in Supabase (Attack Protection) and in `TURNSTILE_SECRET`.
- [ ] Make yourself a platform admin: steps 6 and 7 of "Run it" in the README.

## 2. Vercel and domain
- [ ] Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_ROOT_DOMAIN`, `VITE_LOGIN_DOMAIN`.
- [ ] Add your domain and a wildcard `*.yourdomain.com` so school links work.

## 3. Paystack (use TEST keys first)
- [ ] Your account: webhook set to the `paystack-webhook` address.
- [ ] A test school: save its own test keys in Payment settings; webhook set in that Paystack account too.
- [ ] Pay a test fee as a parent. Receipt appears, balance drops.
- [ ] Pay a test plan as an owner. School becomes active with a paid-until date.
- [ ] Full refund, part refund, and "Check with Paystack" each work.
- [ ] Switch to live keys only after all of the above.

## 4. People and roles (use two test schools)
- [ ] Register a school, log in as owner, finish setup.
- [ ] Add a bursar, principal, registrar and teacher. Log in as each.
- [ ] Import pupils from an Excel file. Check phone numbers kept their leading zero.
- [ ] Create a parent and a student login. Log in as each.
- [ ] Confirm nobody sees the other school's data.

- [ ] Security: with two test schools, try to read or change the other school's pupils, payments and scores as each role (it must fail). Try to edit your own school's plan dates through the API (must fail).
- [ ] Supabase, Authentication: set minimum password length to 8 or more, review the Rate Limits page (sign-ins and sign-ups per hour), and turn on leaked-password protection if your plan has it. The app's own lockout after 5 wrong tries is only a courtesy; the server limit is the real protection.
- [ ] Turn on Supabase backups and do one restore test.

## 5. Before the public sees it
- [ ] Fill in every [square bracket] in `src/legal/company.ts` (business name, CAC number, address, support email and phone, data protection email, state for disputes, NDPC status, data region, retention, refund days, effective date).
- [ ] A Nigerian lawyer reads all five legal pages and the pricing/refund choices; then run `npm run preflight` (it checks the company details are filled in).
- [ ] Check whether the business must register with the NDPC (data controller or processor of major importance) and appoint a data protection contact.
- [ ] Tell each school, during setup, that THEY choose who pays Paystack's fee in their own Paystack dashboard.

## 6. Switching on AI and Paystack subaccounts (both are built and OFF)
- [ ] Apply the four new migrations (`npm run db:push`): `20261211100000_ai_assist.sql`, `20261211100100_paystack_subaccount.sql`, `20261212100000_cbt.sql`, `20261213100000_entrance_exam.sql`.
- [ ] Deploy the functions: `supabase functions deploy ai-assist` and `supabase functions deploy paystack-subaccount` (also redeploy `paystack-pay`, `paystack-verify`, and `paystack-webhook --no-verify-jwt`).
- [ ] AI: `supabase secrets set ANTHROPIC_API_KEY=...` (optional `AI_MODEL=...`). Then on the admin page, Plans and billing: set the AI price per 1,000 tokens (check your real cost first, then add your margin), tick Switch AI on, save. Test with one teacher: report comment and lesson plan draft. Watch `ai_usage` for the first week.
- [ ] Subaccounts, only after CAC: `supabase secrets set PLATFORM_PAYSTACK_SECRET=...` (the same key billing uses), set the Paystack webhook of YOUR Paystack account to the `paystack-webhook` address, then tick Open Paystack subaccounts. Make one test payout request with a real school account, approve it, and pay N100 as a parent. Check Paystack shows your share and the school's settlement.
- [ ] Decide what happens when a school has both its own Paystack and a subaccount: today its own keys win.
## 7. Trying CBT before a real exam
- [ ] In the demo or a test school: make a 5-question exam as a teacher, upload the template sheet, Make ready, then on a SECOND computer sign in as a pupil of that class (Exam menu) and enter the code.
- [ ] On the pupil computer, pull the network cable (or turn off wifi) halfway, keep answering, turn it back on, and confirm the teacher's monitor shows the answers arriving.
- [ ] Refresh the pupil page in the middle: it must go straight back in with the answers kept.
- [ ] Finish the exam, send the marks to the CA column, and check they appear as DRAFTS under Enter scores.
- [ ] Do a real lab run with 3 to 5 pupils before the first full class. Check the lab computers have a current browser and can reach the Gradeva address.
## 8. Testing the entrance exam end to end (about 20 minutes, two browsers or two computers)
Use a test school, not a real one. You need Computer A (you, as proprietor or registrar) and Computer B (a pretend candidate).
- [ ] A: log in as proprietor, open **Entrance exam** (if it is missing, Modules page: switch on "Entrance exam"). Press **New entrance exam**: name "Test Entrance", class "JSS 1", 10 minutes, pass mark 50. Leave the number prefix as suggested. Save.
- [ ] A: on **Questions and run**, upload a few questions with the template (Download template first), or add three by hand. Press **Make exam ready**.
- [ ] A: on **Candidates**, press **Download template**, fill 3 rows (use real phone numbers of people you can message), upload it. You should see "3 candidates added" and a PINs panel. Press **Print slips** (or just note a number and PIN). Try **Add one candidate** too.
- [ ] B: open the school link + `/exam` (the school home also has a "Computer exam" button). Type the exam number and a WRONG PIN 5 times: the fifth should lock that number for 10 minutes. Then use another candidate's number and the right PIN. You should see "Waiting for the exam to start".
- [ ] A: on **Questions and run** press **Start for everyone**, then **Yes, start**. B's screen should open the exam by itself within 4 seconds.
- [ ] B: answer, then turn off wifi for 30 seconds, keep answering, turn it back on. The warning should show and then clear. Refresh the page mid-exam: it should go straight back in.
- [ ] A: watch the live list (Writing, Connection lost, Handed in). On B press **Submit exam**. Press **Finish exam** on A.
- [ ] A: open **Results**: ranking, pass mark, Passed or Below. Choose Admit for one candidate, Waitlist for another, then fill **Into class** and **First admission number** and **Review and admit**. Check the parent login appears once. Open Admissions: the child is admitted.
- [ ] A: in **Tell the parents** press **WhatsApp** for a candidate (it opens WhatsApp with the message) and **Print result letters**.
- [ ] Pupils: with a class exam made as in section 7, sign in at `/exam` with an admission number and PIN. The exam for that class should open by itself, with no code typed.

