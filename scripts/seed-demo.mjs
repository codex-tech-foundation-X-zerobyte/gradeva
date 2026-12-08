// Creates the five demo logins and builds the read-only demo school. Run it yourself, never from the app.
//   SUPABASE_URL=https://xxxx.supabase.co SUPABASE_SERVICE_ROLE_KEY=... DEMO_PASSWORD='a-long-password' npm run demo:seed
// Run it again at any time to refresh the sample data (dates move to the current term). The service key stays on your machine.
import { createClient } from '@supabase/supabase-js';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DEMO_PASSWORD } = process.env;
const DOMAIN = process.env.DEMO_EMAIL_DOMAIN || 'demo.gradeva.app';
const ROLES = ['owner', 'principal', 'bursar', 'teacher', 'parent'];
const NAMES = { owner: 'Demo Proprietor', principal: 'Demo Principal', bursar: 'Demo Bursar', teacher: 'Demo Teacher', parent: 'Demo Parent' };

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) { console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'); process.exit(1); }
if (!DEMO_PASSWORD || DEMO_PASSWORD.length < 12) { console.error('Set DEMO_PASSWORD to at least 12 characters. The same value goes in VITE_DEMO_PASSWORD.'); process.exit(1); }

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

async function findUser(email) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email === email);
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

const ids = {};
for (const role of ROLES) {
  const email = `demo-${role}@${DOMAIN}`;
  const made = await admin.auth.admin.createUser({ email, password: DEMO_PASSWORD, email_confirm: true, user_metadata: { full_name: NAMES[role], demo: true } });
  if (made.error) {
    const user = await findUser(email);
    if (!user) throw made.error;
    const upd = await admin.auth.admin.updateUserById(user.id, { password: DEMO_PASSWORD, email_confirm: true });
    if (upd.error) throw upd.error;
    ids[role] = user.id;
  } else ids[role] = made.data.user.id;
  console.log(`ok  ${email}`);
}

const { data, error } = await admin.rpc('seed_demo_school', { p_owner: ids.owner, p_principal: ids.principal, p_bursar: ids.bursar, p_teacher: ids.teacher, p_parent: ids.parent });
if (error) { console.error('Could not build the demo school:', error.message); process.exit(1); }
const extras = await admin.rpc('seed_demo_extras');
if (extras.error) { console.error('Could not add the demo timetable and homework:', extras.error.message); process.exit(1); }
console.log(`Demo school ready (${data}). Visit the demo address of your site, for example demo.${process.env.ROOT_DOMAIN || 'your-domain'}.`);
