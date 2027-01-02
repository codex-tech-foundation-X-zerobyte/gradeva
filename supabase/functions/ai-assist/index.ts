// AI helper for teachers: report card comments (batched), lesson plan drafts, test questions.
// Free-first chain: Gemini Flash-Lite -> Gemma 4 -> Groq (only if GROQ_API_KEY is set).
// Keys live ONLY here, as secrets: GEMINI_API_KEY (required), GROQ_API_KEY (optional).
// Model overrides: AI_MODEL_PRIMARY, AI_MODEL_FALLBACK. AI_TIER=paid removes the free-quota routing.
// Off until the super admin switches AI on. Within a school's daily cap it is free;
// past the cap the existing credit packs pay. Teacher approves every draft before anything saves.
import { clients, cors, json, logError } from '../_shared/paystack.ts';
import {
  buildPrompt, cacheKeyMaterial, cleanText, costKobo, estimateTokens, FEATURE_ROLES,
  MODEL_FALLBACK, MODEL_GROQ, MODEL_PRIMARY, parseComments, parseQuestions, PER_MINUTE_LIMIT, routeOrder,
} from '../_shared/ai.ts';

const RESTING = 'AI is resting for today. It returns by 9am tomorrow. You can write it yourself for now.';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface ModelResult { text: string; tokensIn: number; tokensOut: number }
class QuotaError extends Error {}
class BusyError extends Error {}

async function callGemini(key: string, model: string, system: string, user: string, maxTokens: number, wantJson: boolean): Promise<ModelResult> {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { maxOutputTokens: maxTokens, temperature: 0.7, ...(wantJson ? { responseMimeType: 'application/json' } : {}) },
    }),
  });
  if (r.status === 429) throw new QuotaError(model);
  if (!r.ok) throw new BusyError(`${model} answered ${r.status}`);
  const out = await r.json();
  const text = (out.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('\n').trim();
  if (!text) throw new BusyError(`${model} returned nothing`);
  return { text, tokensIn: Number(out.usageMetadata?.promptTokenCount ?? 0), tokensOut: Number(out.usageMetadata?.candidatesTokenCount ?? 0) };
}

async function callGroq(key: string, system: string, user: string, maxTokens: number): Promise<ModelResult> {
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: MODEL_GROQ, max_tokens: maxTokens, temperature: 0.7, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
  });
  if (r.status === 429) throw new QuotaError(MODEL_GROQ);
  if (!r.ok) throw new BusyError(`groq answered ${r.status}`);
  const out = await r.json();
  const text = String(out.choices?.[0]?.message?.content ?? '').trim();
  if (!text) throw new BusyError('groq returned nothing');
  return { text, tokensIn: Number(out.usage?.prompt_tokens ?? 0), tokensOut: Number(out.usage?.completion_tokens ?? 0) };
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const geminiKey = Deno.env.get('GEMINI_API_KEY') ?? Deno.env.get('GOOGLE_AI_API_KEY') ?? Deno.env.get('GOOGLE_GENERATIVE_AI_API_KEY');
    const groqKey = Deno.env.get('GROQ_API_KEY');
    const { caller, admin } = clients(req);
    const { data: u } = await caller.auth.getUser();
    if (!u.user) return json({ error: 'Please log in again.' }, 401);
    const b = await req.json(); const sid = String(b.school_id ?? '');

    const built = buildPrompt(b.feature, b.input);
    if ('error' in built) return json({ error: built.error }, 400);
    if (!(await caller.rpc('has_role', { sid, roles: FEATURE_ROLES[built.feature] })).data) return json({ error: 'Your role cannot use this.' }, 403);
    if ((await caller.rpc('school_writable', { sid })).data !== true) return json({ error: 'This school is read-only.' }, 403);

    const st = (await admin.rpc('ai_status_internal', { p_school: sid })).data as {
      enabled: boolean; remaining_kobo: number; price_per_1k: number; daily_cap: number; used_today: number; flash_used_today: number;
    } | null;
    if (!st?.enabled || !geminiKey) return json({ error: 'AI is not switched on yet.' }, 403);

    // Shared cache (lesson notes + CBT only; comments are never cached).
    const material = cacheKeyMaterial(built.feature, b.input);
    const cacheKey = material ? await sha256(material) : null;
    if (cacheKey) {
      const { data: hit } = await admin.from('ai_cache').select('payload,model,hits,created_at').eq('cache_key', cacheKey).maybeSingle();
      const fresh = hit && Date.now() - new Date(hit.created_at as string).getTime() < 180 * 24 * 3600 * 1000;
      if (hit && fresh) {
        await admin.from('ai_cache').update({ hits: Number(hit.hits ?? 0) + 1 }).eq('cache_key', cacheKey);
        await admin.rpc('ai_log_cached', { p_school: sid, p_user: u.user.id, p_feature: built.feature, p_model: hit.model ?? null });
        return json({ ...(hit.payload as Record<string, unknown>), cached: true, backup: false, cost_kobo: 0 });
      }
    }

    // Reserve first, under a lock: free inside the daily cap, credit packs past it.
    const worst = costKobo(estimateTokens(built.prompt.system + built.prompt.user) + built.prompt.maxTokens, st.price_per_1k);
    const rsv = await admin.rpc('ai_reserve', { p_school: sid, p_user: u.user.id, p_feature: built.feature, p_worst_kobo: worst, p_per_minute: PER_MINUTE_LIMIT });
    if (rsv.error) {
      const m = rsv.error.message;
      if (m.includes('rate_limited')) return json({ error: 'Too many requests. Wait a minute and try again.' }, 429);
      if (m.includes('teacher_cap')) return json({ error: 'You have used your share of the school AI for today. It returns tomorrow morning, or the proprietor can buy an AI pack under Storage and AI.' }, 429);
      if (m.includes('daily_cap') || m.includes('no_credit')) return json({ error: RESTING, resting: true }, 429);
      logError('ai-assist', m);
      return json({ error: 'Something went wrong. Nothing was charged.' }, 500);
    }
    const reservation = (rsv.data as { id: string; overflow: boolean }).id;
    const overflow = (rsv.data as { overflow: boolean }).overflow === true;

    const paid = Deno.env.get('AI_TIER') === 'paid';
    const primary = Deno.env.get('AI_MODEL_PRIMARY') ?? MODEL_PRIMARY;
    const fallback = Deno.env.get('AI_MODEL_FALLBACK') ?? MODEL_FALLBACK;
    const order = routeOrder(built.feature, paid ? 0 : Number(st.flash_used_today ?? 0), Boolean(groqKey))
      .map((m) => (m === MODEL_PRIMARY ? primary : m === MODEL_FALLBACK ? fallback : m));

    let settled = false;
    try {
      let lastQuota = false;
      for (const model of order) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const out = model === MODEL_GROQ
              ? await callGroq(groqKey!, built.prompt.system, built.prompt.user, built.prompt.maxTokens)
              : await callGemini(geminiKey, model, built.prompt.system, built.prompt.user, built.prompt.maxTokens, built.prompt.json);
            // Validate per feature before anything reaches the teacher.
            let payload: Record<string, unknown>;
            if (built.feature === 'report_comment') {
              const count = Array.isArray(b.input?.pupils) ? b.input.pupils.length : 1;
              const comments = parseComments(out.text, count);
              if (comments.length === 0) throw new BusyError('comments unreadable');
              payload = { comments, text: comments[0]?.comment ?? '' };
            } else if (built.feature === 'cbt_questions') {
              const questions = parseQuestions(out.text);
              if (questions.length === 0) throw new BusyError('questions unreadable');
              payload = { questions, usable: questions.length, requested: Number(b.input?.count) || questions.length, text: JSON.stringify(questions) };
            } else {
              const text = cleanText(out.text, 8000) ? out.text.trim().slice(0, 8000) : '';
              if (!text) throw new BusyError('lesson unreadable');
              payload = { text };
            }
            const cost = overflow ? costKobo(out.tokensIn + out.tokensOut, st.price_per_1k) : 0;
            await admin.rpc('ai_settle', { p_id: reservation, p_in: out.tokensIn, p_out: out.tokensOut, p_cost: cost, p_model: model });
            settled = true;
            if (cacheKey) {
              await admin.from('ai_cache').upsert({ cache_key: cacheKey, feature: built.feature, payload, model, hits: 0, created_at: new Date().toISOString() });
              await admin.from('ai_cache').delete().lt('created_at', new Date(Date.now() - 180 * 24 * 3600 * 1000).toISOString());
            }
            return json({ ...payload, model, backup: model !== primary, cached: false, cost_kobo: cost });
          } catch (e) {
            if (e instanceof QuotaError) { lastQuota = true; break; } // never retry-loop a 429: next model
            logError('ai-assist', e);
            if (attempt === 0) { await sleep(2000); continue; }
            break; // second failure on this model: next model
          }
        }
      }
      if (lastQuota) return json({ error: RESTING, resting: true }, 429);
      return json({ error: 'The AI service is busy. Nothing was charged. Try again in a moment.' }, 502);
    } finally {
      if (!settled) await admin.rpc('ai_release', { p_id: reservation });
    }
  } catch (e) {
    logError('ai-assist', e);
    return json({ error: 'Something went wrong. Nothing was charged.' }, 500);
  }
});
