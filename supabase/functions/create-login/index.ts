// Creates and resets logins for staff, parents and students. Runs on the server with the service key,
// after checking the caller's role with their own token. Deploy: supabase functions deploy create-login
// Secret needed: supabase secrets set LOGIN_DOMAIN=login.yourdomain.com
import { clients, cors, json, logError } from '../_shared/paystack.ts';
import { toAuthEmail } from '../_shared/identity.ts';

// Logins made here carry this flag. The database refuses sign-ups on the login domain without it, so nobody can pre-register a parent's or pupil's login address.
const APP_META = { gradeva_login: true };

function secret(kind: 'parent' | 'student' | 'staff'): string {
  const a = new Uint32Array(12);
  crypto.getRandomValues(a);
  if (kind === 'student') return Array.from(a.slice(0, 8), (n) => n % 10).join(''); // 8-digit PIN (pupils type it; guessing is rate-limited by Supabase Auth)
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alike characters
  // 12 characters for staff and parents: an 8-character generated password is
  // too small a space if one is ever leaked or guessed at offline.
  return Array.from(a, (n) => chars[n % chars.length]).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const loginDomain = Deno.env.get('LOGIN_DOMAIN');
    if (!loginDomain) return json({ error: 'LOGIN_DOMAIN is not set' }, 500);
    const { caller, admin } = clients(req);

    const { data: u } = await caller.auth.getUser();
    if (!u.user) return json({ error: 'Please log in again.' }, 401);

    const b = await req.json();
    const sid: string = b.school_id;
    if (typeof sid !== 'string' || !/^[0-9a-f-]{36}$/i.test(sid)) return json({ error: 'Unknown school.' }, 400);
    if (b.target_ids !== undefined && (!Array.isArray(b.target_ids) || b.target_ids.length > 200 || b.target_ids.some((x: unknown) => typeof x !== 'string'))) return json({ error: 'Choose who to do this for.' }, 400);
    // Every login created or reset is written to the audit log (who did it, for
    // how many people; never the password itself).
    const audit = async (action: string, count: number) => { if (count > 0) await admin.from('audit_log').insert({ school_id: sid, actor: u.user.id, action, detail: { count } }); };
    const allowed = async (roles: string[]) => (await caller.rpc('has_role', { sid, roles })).data === true;
    const writable = (await caller.rpc('school_writable', { sid })).data === true;
    if (!writable) return json({ error: 'This school is read-only. Please renew to make changes.' }, 403);
    const { data: school } = await admin.from('schools').select('slug').eq('id', sid).single();
    if (!school) return json({ error: 'School not found.' }, 404);

    const results: { id: string; login: string; secret: string }[] = [];

    if (b.action === 'staff') {
      if (!(await allowed(['owner']))) return json({ error: 'Only the proprietor can add staff.' }, 403);
      if (!['principal', 'bursar', 'registrar', 'teacher'].includes(b.role)) return json({ error: 'Choose a role.' }, 400);
      const ident = String(b.identifier ?? '').trim(); const fullName = String(b.full_name ?? '').trim();
      if (ident.length < 5 || ident.length > 100 || fullName.length < 2 || fullName.length > 100) return json({ error: 'Enter the person\'s name and phone number or email.' }, 400);
      const pw = secret('staff');
      const email = toAuthEmail('staff', school.slug, ident, loginDomain);
      const { data, error } = await admin.auth.admin.createUser({ email, password: pw, email_confirm: true, user_metadata: { full_name: fullName }, app_metadata: APP_META });
      if (error || !data.user) return json({ error: 'That phone number or email already has an account.' }, 409);
      const added = await admin.from('members').insert({ school_id: sid, user_id: data.user.id, role: b.role, full_name: fullName });
      if (added.error) { await admin.auth.admin.deleteUser(data.user.id); logError('create-login', added.error.message); return json({ error: 'Could not add this person. Nothing was created. Please try again.' }, 500); }
      await audit('login:staff_created', 1);
      return json({ results: [{ id: data.user.id, login: ident, secret: pw }] });
    }

    if (b.action === 'reset' && b.kind === 'staff') {
      if (!(await allowed(['owner']))) return json({ error: 'Only the proprietor can reset staff passwords.' }, 403);
      if (!Array.isArray(b.target_ids) || b.target_ids.length === 0) return json({ error: 'Choose who to do this for.' }, 400);
      const { data: rows } = await admin.from('members').select('user_id,full_name,role').eq('school_id', sid).neq('role', 'owner').in('user_id', b.target_ids as string[]);
      for (const m of rows ?? []) {
        const pw = secret('staff');
        const upd = await admin.auth.admin.updateUserById(m.user_id, { password: pw });
        if (upd.error) { logError('create-login', upd.error.message); continue; } // never hand out a password that was not actually set
        results.push({ id: m.user_id, login: m.full_name ?? m.role, secret: pw });
      }
      await audit('login:staff_password_reset', results.length);
      return json({ results });
    }

    if (b.action === 'create' || b.action === 'reset') {
      if (b.kind !== 'parent' && b.kind !== 'student') return json({ error: 'Choose parents or pupils.' }, 400);
      const kind: 'parent' | 'student' = b.kind;
      const table = kind === 'parent' ? 'parents' : 'students';
      if (!Array.isArray(b.target_ids) || b.target_ids.length === 0) return json({ error: 'Choose who to do this for.' }, 400);
      const ids: string[] = (b.target_ids as string[]).slice(0, 200);
      const { data: rows } = await admin.from(table).select('*').eq('school_id', sid).in('id', ids);
      for (const r of rows ?? []) {
        const allowedHere = kind === 'student' && b.action === 'reset'
          ? (await allowed(['owner', 'registrar'])) || (await caller.rpc('teaches_class', { sid, cid: r.class_id })).data === true
          : await allowed(['owner', 'registrar']);
        if (!allowedHere) return json({ error: 'You are not allowed to do that.' }, 403);
        const login = kind === 'parent' ? r.phone : r.admission_no;
        const pw = secret(kind);
        if (b.action === 'reset' && r.user_id) {
          const upd = await admin.auth.admin.updateUserById(r.user_id, { password: pw });
          if (upd.error) { logError('create-login', upd.error.message); continue; }
        } else if (!r.user_id) {
          const email = toAuthEmail(kind, school.slug, login, loginDomain);
          const { data, error } = await admin.auth.admin.createUser({ email, password: pw, email_confirm: true, user_metadata: { full_name: r.full_name }, app_metadata: APP_META });
          if (error || !data.user) continue; // already has an account: skip, use reset instead
          await admin.from(table).update({ user_id: data.user.id }).eq('id', r.id);
        } else continue;
        results.push({ id: r.id, login, secret: pw });
      }
      await audit(`login:${kind}_${b.action === 'reset' ? 'password_reset' : 'created'}`, results.length);
      return json({ results });
    }
    return json({ error: 'Unknown action.' }, 400);
  } catch (e) {
    logError('create-login', e);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});
