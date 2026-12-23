// AI helper for teachers: report card comments, lesson plan drafts, test questions.
// The AI key lives ONLY here, as a secret. Deploy: supabase functions deploy ai-assist
// Secrets: supabase secrets set ANTHROPIC_API_KEY=...   (optional: AI_MODEL=claude-haiku-5-5)
// It is off until the super admin switches AI on and sets a price per 1,000 tokens on the admin page. No price is invented.
import { clients, cors, json, logError } from '../_shared/paystack.ts';
import { buildPrompt, costKobo, estimateTokens, FEATURE_ROLES, PER_MINUTE_LIMIT } from '../_shared/ai.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const key = Deno.env.get('ANTHROPIC_API_KEY');
    const { caller, admin } = clients(req);
    const { data: u } = await caller.auth.getUser();
    if (!u.user) return json({ error: 'Please log in again.' }, 401);
    const b = await req.json(); const sid = String(b.school_id ?? '');

    const built = buildPrompt(b.feature, b.input);
    if ('error' in built) return json({ error: built.error }, 400);
    if (!(await caller.rpc('has_role', { sid, roles: FEATURE_ROLES[built.feature] })).data) return json({ error: 'Your role cannot use this.' }, 403);
    if ((await caller.rpc('school_writable', { sid })).data !== true) return json({ error: 'This school is read-only.' }, 403);

    const st = (await admin.rpc('ai_status_internal', { p_school: sid })).data as { enabled: boolean; remaining_kobo: number; price_per_1k: number; session: string | null; term: number | null } | null;
    if (!st?.enabled || !key) return json({ error: 'AI is not switched on yet.' }, 403);
    // The most this request could cost is reserved first, under a lock, so many requests at once cannot spend past the credit.
    const worst = costKobo(estimateTokens(built.prompt.system + built.prompt.user) + built.prompt.maxTokens, st.price_per_1k);
    const rsv = await admin.rpc('ai_reserve', { p_school: sid, p_user: u.user.id, p_feature: built.feature, p_worst_kobo: worst, p_per_minute: PER_MINUTE_LIMIT });
    if (rsv.error) {
      if (rsv.error.message.includes('rate_limited')) return json({ error: 'Too many requests. Wait a minute and try again.' }, 429);
      if (rsv.error.message.includes('no_credit')) return json({ error: 'Not enough AI credit left. The proprietor can buy an AI pack under Storage and AI.' }, 402);
      logError('ai-assist', rsv.error.message);
      return json({ error: 'Something went wrong. Nothing was charged.' }, 500);
    }
    const reservation = rsv.data as string;
    let settled = false;
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: Deno.env.get('AI_MODEL') ?? 'claude-haiku-5-5', max_tokens: built.prompt.maxTokens, system: built.prompt.system, messages: [{ role: 'user', content: built.prompt.user }] }) });
      if (!r.ok) { logError('ai-assist', `AI service answered ${r.status}`); return json({ error: 'The AI service is busy. Nothing was charged. Try again in a moment.' }, 502); }
      const out = await r.json();
      const text = (out.content ?? []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('\n').trim();
      const tin = Number(out.usage?.input_tokens ?? 0), tout = Number(out.usage?.output_tokens ?? 0);
      const cost = costKobo(tin + tout, st.price_per_1k);
      await admin.rpc('ai_settle', { p_id: reservation, p_in: tin, p_out: tout, p_cost: cost });
      settled = true;
      return json({ text, cost_kobo: cost });
    } finally {
      if (!settled) await admin.rpc('ai_release', { p_id: reservation });   // the call failed: give the reserved credit back
    }
  } catch (e) {
    logError('ai-assist', e);
    return json({ error: 'Something went wrong. Nothing was charged.' }, 500);
  }
});
