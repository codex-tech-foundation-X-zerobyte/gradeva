// Creates and resets logins for staff, parents and students. Runs on the server with the service key,
// after checking the caller's role with their own token. Deploy: supabase functions deploy create-login
// Secret needed: supabase secrets set LOGIN_DOMAIN=login.yourdomain.com
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { toAuthEmail } from '../_shared/identity.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function secret(kind: 'parent' | 'student' | 'staff'): string {
  const a = new Uint32Array(10);
  crypto.getRandomValues(a);
  if (kind === 'student') return Array.from(a.slice(0, 6), (n) => n % 10).join(''); // 6-digit PIN
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alike characters
  return Array.from(a.slice(0, 8), (n) => chars[n % chars.length]).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const loginDomain = Deno.env.get('LOGIN_DOMAIN');
    if (!loginDomain) return json({ error: 'LOGIN_DOMAIN is not set' }, 500);
    const auth = req.headers.get('Authorization') ?? '';
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const { data: u } = await caller.auth.getUser();
    if (!u.user) return json({ error: 'Please log in again.' }, 401);

    const b = await req.json();
    const sid: string = b.school_id;
    const allowed = async (roles: string[]) => (await caller.rpc('has_role', { sid, roles })).data === true;
    const writable = (await caller.rpc('school_writable', { sid })).data === true;
    if (!writable) return json({ error: 'This school is read-only. Please renew to make changes.' }, 403);
    const { data: school } = await admin.from('schools').select('slug').eq('id', sid).single();
    if (!school) return json({ error: 'School not found.' }, 404);

    const results: { id: string; login: string; secret: string }[] = [];

    if (b.action === 'staff') {
      if (!(await allowed(['owner']))) return json({ error: 'Only the proprietor can add staff.' }, 403);
      if (!['principal', 'bursar', 'registrar', 'teacher'].includes(b.role)) return json({ error: 'Choose a role.' }, 400);
      const pw = secret('staff');
      const email = toAuthEmail('staff', school.slug, String(b.identifier), loginDomain);
      const { data, error } = await admin.auth.admin.createUser({ email, password: pw, email_confirm: true, user_metadata: { full_name: b.full_name } });
      if (error || !data.user) return json({ error: 'That phone number or email already has an account.' }, 409);
      await admin.from('members').insert({ school_id: sid, user_id: data.user.id, role: b.role, full_name: b.full_name });
      return json({ results: [{ id: data.user.id, login: String(b.identifier), secret: pw }] });
    }

    if (b.action === 'reset' && b.kind === 'staff') {
      if (!(await allowed(['owner']))) return json({ error: 'Only the proprietor can reset staff passwords.' }, 403);
      const { data: rows } = await admin.from('members').select('user_id,full_name,role').eq('school_id', sid).neq('role', 'owner').in('user_id', b.target_ids as string[]);
      for (const m of rows ?? []) {
        const pw = secret('staff');
        await admin.auth.admin.updateUserById(m.user_id, { password: pw });
        results.push({ id: m.user_id, login: m.full_name ?? m.role, secret: pw });
      }
      return json({ results });
    }

    if (b.action === 'create' || b.action === 'reset') {
      const kind: 'parent' | 'student' = b.kind;
      const table = kind === 'parent' ? 'parents' : 'students';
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
          await admin.auth.admin.updateUserById(r.user_id, { password: pw });
        } else if (!r.user_id) {
          const email = toAuthEmail(kind, school.slug, login, loginDomain);
          const { data, error } = await admin.auth.admin.createUser({ email, password: pw, email_confirm: true, user_metadata: { full_name: r.full_name } });
          if (error || !data.user) continue; // already has an account: skip, use reset instead
          await admin.from(table).update({ user_id: data.user.id }).eq('id', r.id);
        } else continue;
        results.push({ id: r.id, login, secret: pw });
      }
      return json({ results });
    }
    return json({ error: 'Unknown action.' }, 400);
  } catch (_e) {
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});
