#!/usr/bin/env node
// Launch preflight:  npm run preflight        (add DB_URL=postgres://... to also check the live database)
// It checks what can be checked from here and lists what only the Supabase and Paystack dashboards can confirm. Exit code 1 if anything it can check is not ready.
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

let failed = 0;
const ok = (m) => console.log(`  \u2714 ${m}`);
const bad = (m) => { failed++; console.log(`  \u2718 ${m}`); };
const hand = (m) => console.log(`  \u25A1 ${m}`);

const env = { ...process.env };
for (const f of ['.env.production', '.env.local', '.env']) if (existsSync(f)) for (const l of readFileSync(f, 'utf8').split('\n')) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in env)) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }

console.log('\nCompany and legal details (src/legal/company.ts)');
const company = readFileSync('src/legal/company.ts', 'utf8');
const field = (k) => (company.match(new RegExp(`${k}:\\s*'([^']*)'`)) ?? [])[1] ?? '';
for (const [k, why] of [['supportEmail', 'people need an address to reach you'], ['supportPhone', 'a phone number for schools and parents'], ['address', 'an office address in Nigeria'], ['registration', 'your CAC registration number']])
  field(k) ? ok(`${k} is filled in`) : bad(`${k} is empty (${why})`);
/we will register/i.test(field('ndpcRegistration')) ? bad('ndpcRegistration still says "we will register": change it once you have registered with the NDPC, or confirm with a lawyer that you do not need to') : ok('ndpcRegistration filled in');
hand('A Nigerian lawyer has read the Terms, Privacy Policy and Data protection notice (they cover children\'s data and, if AI is switched on, send pupil names and scores to an AI provider abroad).');

console.log('\nSettings for the website (.env.production or the host\'s environment)');
for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_ROOT_DOMAIN', 'VITE_LOGIN_DOMAIN']) env[k] && !/example/.test(env[k]) ? ok(`${k} is set`) : bad(`${k} is missing or still the example value`);
env.VITE_TURNSTILE_SITE_KEY ? ok('VITE_TURNSTILE_SITE_KEY is set (CAPTCHA shown)') : bad('VITE_TURNSTILE_SITE_KEY is empty: the sign-in, register and admissions forms have no CAPTCHA');
env.VITE_DEMO_PASSWORD ? (env.VITE_DEMO_PASSWORD.length >= 12 ? ok('demo password is set and long (it is public in the website code, so it must protect nothing but sample data)') : bad('VITE_DEMO_PASSWORD is shorter than 12 characters')) : hand('No demo password set: the demo school login will not work (fine if you are not showing a demo).');

console.log('\nLive database (needs DB_URL)');
if (!env.DB_URL) hand('Skipped. Run  DB_URL=postgres://... npm run preflight  to check the database too.');
else {
  const q = (sql) => execFileSync('psql', [env.DB_URL, '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();
  try {
    q("select 1") === '1' ? ok('database reachable') : bad('database answered oddly');
    Number(q("select count(*) from pg_trigger where tgname like 'ss\\_%' and not tgisinternal")) >= 29 ? ok('same-school guards are installed') : bad('same-school guards are missing: run  npm run db:push');
    q("select value from platform_settings where key = 'login_domain'") ? ok('login_domain is set (visitors cannot pre-register parent and pupil logins)') : bad("login_domain is empty: run  update platform_settings set value = 'login.yourdomain.com' where key = 'login_domain';  (same as VITE_LOGIN_DOMAIN)");
    q("select value from platform_settings where key = 'login_domain'") === (env.VITE_LOGIN_DOMAIN ?? '') || !env.VITE_LOGIN_DOMAIN ? ok('login_domain matches VITE_LOGIN_DOMAIN') : bad('login_domain differs from VITE_LOGIN_DOMAIN');
    const plain = Number(q("select count(*) from school_secrets where paystack_secret not like 'enc:v1:%'"));
    plain === 0 ? ok('every stored Paystack secret is encrypted') : bad(`${plain} school(s) still have a plain-text Paystack key: they are encrypted the first time a payment is read, or ask the school to save the keys again (needs SECRETS_ENCRYPTION_KEY)`);
    const mix = q("select count(*) from students s join classes c on c.id = s.class_id where c.school_id <> s.school_id");
    Number(mix) === 0 ? ok('no pupil is in another school\'s class') : bad(`${mix} pupil(s) are in another school's class`);
    const pend = Number(q("select count(*) from schools where status = 'pending' and created_at < now() - interval '14 days'"));
    pend === 0 ? ok('no school has been waiting for approval for more than 14 days') : hand(`${pend} school(s) have been pending for over 14 days: approve or remove them`);
  } catch (e) { bad(`could not query the database: ${String(e.message).split('\n')[0]}`); }
}

console.log('\nOnly the dashboards can confirm these. Tick each one in GO-LIVE.md');
hand('Supabase > Authentication > Providers > Email: password minimum length 8 or more. Confirm-email OFF (the school logins need it).');
hand('Supabase > Authentication > Attack Protection: CAPTCHA ON (Turnstile secret), and the rate limits for sign-ins and sign-ups reviewed.');
hand('Supabase > Edge Functions > Secrets: SECRETS_ENCRYPTION_KEY (32 random bytes, base64), PLATFORM_PAYSTACK_SECRET, LOGIN_DOMAIN, TURNSTILE_SECRET, ALLOWED_ORIGIN_SUFFIX (e.g. .yourdomain.com), ANTHROPIC_API_KEY if AI is on.');
hand('Supabase > Edge Functions: submit-application deployed with --no-verify-jwt (npm run functions:deploy does it).');
hand('Supabase > Storage: buckets exist with their size and file-type limits (npm run db:push creates them).');
hand('Paystack: webhook points to the paystack-webhook address, in your account and in each school\'s own account. Test keys used for the first payments.');
hand('Vercel: the security headers show on your live site (securityheaders.com should give an A).');

console.log(failed ? `\n${failed} thing(s) to fix before launch.\n` : '\nEverything this script can check is ready. Now do the checklist items above by hand.\n');
process.exit(failed ? 1 : 0);
