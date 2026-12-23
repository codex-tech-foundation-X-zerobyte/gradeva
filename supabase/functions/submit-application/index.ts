// The public admission form posts here (not straight to the database), so a CAPTCHA can be checked first.
// Deploy: supabase functions deploy submit-application --no-verify-jwt     (visitors are not signed in)
// Secret: supabase secrets set TURNSTILE_SECRET=...   (Cloudflare Turnstile secret key; until it is set the CAPTCHA check is skipped)
import { clients, cors, json, logError } from '../_shared/paystack.ts';
import { verifyCaptcha } from '../_shared/captcha.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Not allowed.' }, 405);
  try {
    const b = await req.json();
    const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
    if (!(await verifyCaptcha(b.captcha, Deno.env.get('TURNSTILE_SECRET'), ip))) return json({ error: 'Please complete the check ("I am not a robot") and try again.' }, 400);
    const text = (v: unknown, max: number) => String(v ?? '').slice(0, max);
    const { admin } = clients(req);
    const { error } = await admin.rpc('submit_application', {
      p_slug: text(b.slug, 40), p_child: text(b.child, 120), p_dob: b.dob ? text(b.dob, 10) : null, p_class: text(b.class_wanted, 60),
      p_parent: text(b.parent, 120), p_phone: text(b.phone, 30), p_note: text(b.note, 600),
    });
    if (error) {
      // the database messages are written for parents ("This school is not taking applications right now."); anything else is ours to look at
      const known = /^(This school|Enter |Choose |Check |Keep |This phone|The school has)/.test(error.message);
      if (!known) logError('submit-application', error.message);
      return json({ error: known ? error.message : 'Could not send the application. Please try again, or call the school.' }, known ? 400 : 500);
    }
    return json({ ok: true });
  } catch (e) {
    logError('submit-application', e);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});
