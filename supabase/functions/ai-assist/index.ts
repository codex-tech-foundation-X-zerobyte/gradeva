// AI helper for teachers: report card comments, lesson plan drafts, test questions.
// The AI key lives ONLY here, as a secret. Deploy: supabase functions deploy ai-assist
// Secrets: supabase secrets set ANTHROPIC_API_KEY=...   (optional: AI_MODEL=claude-haiku-5-5)
// It is off until the super admin switches AI on and sets a price per 1,000 tokens on the admin page. No price is invented.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { buildPrompt, costKobo, estimateTokens, FEATURE_ROLES, PER_MINUTE_LIMIT } from '../_shared/ai.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!; const key = Deno.env.get('ANTHROPIC_API_KEY');
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: u } = await caller.auth.getUser();
    if (!u.user) return json({ error: 'Please log in again.' }, 401);
    const b = await req.json(); const sid = String(b.school_id ?? '');

    const built = buildPrompt(b.feature, b.input);
    if ('error' in built) return json({ error: built.error }, 400);
    if (!(await caller.rpc('has_role', { sid, roles: FEATURE_ROLES[built.feature] })).data) return json({ error: 'Your role cannot use this.' }, 403);
    if ((await caller.rpc('school_writable', { sid })).data !== true) return json({ error: 'This school is read-only.' }, 403);

    const st = (await admin.rpc('ai_status_internal', { p_school: sid })).data as { enabled: boolean; remaining_kobo: number; price_per_1k: number; session: string | null; term: number | null } | null;
    if (!st?.enabled || !key) return json({ error: 'AI is not switched on yet.' }, 403);
    const since = new Date(Date.now() - 60_000).toISOString();
    const { count } = await admin.from('ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', u.user.id).gte('created_at', since);
    if ((count ?? 0) >= PER_MINUTE_LIMIT) return json({ error: 'Too many requests. Wait a minute and try again.' }, 429);

    const worst = costKobo(estimateTokens(built.prompt.system + built.prompt.user) + built.prompt.maxTokens, st.price_per_1k);
    if (st.remaining_kobo < worst) return json({ error: 'Not enough AI credit left. The proprietor can buy an AI pack under Storage and AI.' }, 402);

    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: Deno.env.get('AI_MODEL') ?? 'claude-haiku-5-5', max_tokens: built.prompt.maxTokens, system: built.prompt.system, messages: [{ role: 'user', content: built.prompt.user }] }) });
    if (!r.ok) return json({ error: 'The AI service is busy. Nothing was charged. Try again in a moment.' }, 502);
    const out = await r.json();
    const text = (out.content ?? []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('\n').trim();
    const tin = Number(out.usage?.input_tokens ?? 0), tout = Number(out.usage?.output_tokens ?? 0);
    const cost = costKobo(tin + tout, st.price_per_1k);
    await admin.from('ai_usage').insert({ school_id: sid, user_id: u.user.id, feature: built.feature, session: st.session, term: st.term, tokens_in: tin, tokens_out: tout, cost_kobo: cost });
    return json({ text, cost_kobo: cost });
  } catch {
    return json({ error: 'Something went wrong. Nothing was charged.' }, 500);
  }
});
