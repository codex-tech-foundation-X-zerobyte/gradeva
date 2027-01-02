import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSchools } from './hooks';
import { Dashboard } from './Dashboard';
import { Analytics, Announcements, BillingPayments, PlatformSettings, SupportTickets } from './MorePages';
import { actionLabel, daysLeft, formatNaira, statusLabel, summarise, validatePack, validateCommission, validateAiPrice, validatePlan, type AdminSchool, type Pack, type Plan } from './logic';

function usePlans() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const load = useCallback(async () => {
    const { data } = await supabase.from('plans').select('*').order('sort');
    setPlans((data ?? []) as Plan[]);
  }, []);
  useEffect(() => { load(); }, [load]);
  return { plans, reload: load };
}

const Msg = ({ text }: { text: string | null }) => (text ? <p role="alert" className="error">{text}</p> : null);

export function Overview() {
  const { list, error } = useSchools();
  if (error) return <Msg text={error} />;
  if (!list) return <p>Loading...</p>;
  const s = summarise(list);
  const cards: [string, number][] = [['Active schools', s.active], ['Trials running', s.trials], ['Waiting for approval', s.waiting], ['Trials ended', s.ended], ['Pupils on the platform', s.students]];
  return (
    <div className="kpis">
      {cards.map(([label, n]) => <div className="card" key={label}><p className="muted small">{label}</p><p className="kpi">{n}</p></div>)}
    </div>
  );
}

export function Approvals() {
  const { list, error, reload } = useSchools();
  const { plans } = usePlans();
  const [pick, setPick] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const waiting = (list ?? []).filter((s) => s.status === 'pending' && !s.approved_at);
  const active = plans.filter((p) => p.active);

  async function approve(s: AdminSchool) {
    const plan = pick[s.id] ?? active[0]?.id;
    if (!plan) { setMsg('Add an active plan first.'); return; }
    const { error: e } = await supabase.rpc('approve_school', { sid: s.id, p_plan: plan });
    setMsg(e ? 'You are not allowed to approve schools, or it failed.' : null); reload();
  }
  async function reject(s: AdminSchool) {
    if (!window.confirm(`Suspend ${s.name}? They will not be able to use the system.`)) return;
    const { error: e } = await supabase.rpc('reject_school', { sid: s.id });
    setMsg(e ? 'That did not work.' : null); reload();
  }

  if (error) return <Msg text={error} />;
  if (!list) return <p>Loading...</p>;
  return (
    <div>
      <Msg text={msg} />
      {waiting.length === 0 && <div className="card"><p>No schools are waiting for approval.</p></div>}
      {waiting.map((s) => (
        <div className="card item" key={s.id}>
          <div>
            <strong>{s.name}</strong>
            <p className="muted small">{s.slug} | {s.state} | {s.owner_email ?? 'no email'}</p>
            <p className="small">Setup finished: {s.setup_completed_at ? 'Yes' : 'Not yet'} | Applied {new Date(s.created_at).toLocaleDateString('en-GB')}</p>
          </div>
          <div className="row">
            <select aria-label={`Plan for ${s.name}`} value={pick[s.id] ?? active[0]?.id ?? ''} onChange={(e) => setPick({ ...pick, [s.id]: e.target.value })}>
              {active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button className="btn primary" onClick={() => approve(s)}>Approve</button>
            <button className="btn" onClick={() => reject(s)}>Suspend</button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function Schools({ onlyTrials = false }: { onlyTrials?: boolean }) {
  const { list, error, reload } = useSchools();
  const [msg, setMsg] = useState<string | null>(null);
  if (error) return <Msg text={error} />;
  if (!list) return <p>Loading...</p>;
  const rows = onlyTrials ? list.filter((s) => s.status === 'trial') : list;

  async function run(call: PromiseLike<{ error: unknown }>) { const { error: e } = await call; setMsg(e ? 'That did not work. Check your role and that the school is approved.' : null); reload(); }
  return (
    <div className="card">
      <Msg text={msg} />
      <table className="table"><thead><tr><th>School</th><th>Plan</th><th>Pupils</th><th>Status</th><th>{onlyTrials ? 'Days left' : 'Trial or renewal'}</th><th>Owner</th><th /></tr></thead><tbody>
        {rows.map((s) => {
          const d = daysLeft(s.trial_ends_at);
          return (
            <tr key={s.id}>
              <td><strong>{s.name}</strong><div className="muted small">{s.slug}</div></td>
              <td>{s.plan_name ?? '-'}</td><td>{s.student_count}</td><td>{statusLabel(s)}</td>
              <td>{d === null ? '-' : d > 0 ? `${d} days` : 'Ended'}</td><td className="small">{s.owner_email ?? '-'}</td>
              <td className="row">
                {s.approved_at && <button className="btn" onClick={() => run(supabase.rpc('extend_trial', { sid: s.id, p_days: 7 }))}>Extend 7 days</button>}
                {s.approved_at && s.plan_id && s.status !== 'active' && <button className="btn" onClick={() => window.confirm(`Mark ${s.name} as paid and active?`) && run(supabase.rpc('activate_school', { sid: s.id, p_plan: s.plan_id }))}>Mark paid</button>}
              </td>
            </tr>
          );
        })}
        {rows.length === 0 && <tr><td colSpan={7}>Nothing here yet.</td></tr>}
      </tbody></table>
    </div>
  );
}

export function PlansAndBilling() {
  const { plans, reload } = usePlans();
  const [draft, setDraft] = useState<Plan[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => { setDraft(plans); }, [plans]);
  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      const r = await supabase.from('platform_admins').select('role').eq('user_id', data.user?.id ?? '').maybeSingle();
      setCanEdit(r.data?.role === 'super');
    });
  }, []);

  if (!draft) return <p>Loading...</p>;
  const set = (i: number, patch: Partial<Plan>) => setDraft(draft.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const num = (v: string) => (v === '' ? NaN : Number(v));

  async function save() {
    for (const p of draft!) { const problem = validatePlan(p); if (problem) { setMsg(`${p.name || 'A plan'}: ${problem}`); return; } }
    const { error } = await supabase.from('plans').upsert(draft!.map((p, i) => ({ ...p, sort: i + 1 })));
    if (error) setMsg('Could not save. Only the super admin can change plans.'); else { setMsg(null); setSaved(true); reload(); }
  }

  return (
    <div className="card">
      {!canEdit && <p className="notice">Only the super admin can edit plans. You can view them.</p>}
      <table className="table"><thead><tr><th>Plan name</th><th>Student limit</th><th>Price per term (₦)</th><th>Price per year (₦)</th><th>AI credit per term (₦)</th><th>AI requests per day</th><th>Storage (GB)</th><th>On sale</th></tr></thead><tbody>
        {draft.map((p, i) => (
          <tr key={p.id ?? `new-${i}`}>
            <td><input aria-label="Plan name" disabled={!canEdit} value={p.name} onChange={(e) => set(i, { name: e.target.value })} /></td>
            <td><input aria-label="Student limit" type="number" disabled={!canEdit} value={Number.isNaN(p.student_limit) ? '' : p.student_limit} onChange={(e) => set(i, { student_limit: num(e.target.value) })} /></td>
            <td><input aria-label="Price per term" type="number" disabled={!canEdit} value={Number.isNaN(p.price_term) ? '' : p.price_term} onChange={(e) => set(i, { price_term: num(e.target.value) })} /><div className="muted small">{Number.isNaN(p.price_term) ? '' : formatNaira(p.price_term)}</div></td>
            <td><input aria-label="Price per year" type="number" disabled={!canEdit} value={Number.isNaN(p.price_year) ? '' : p.price_year} onChange={(e) => set(i, { price_year: num(e.target.value) })} /><div className="muted small">{Number.isNaN(p.price_year) ? '' : formatNaira(p.price_year)}</div></td>
            <td><input aria-label="AI credit per term" type="number" disabled={!canEdit} value={Number.isNaN(p.ai_credit_naira) ? '' : p.ai_credit_naira} onChange={(e) => set(i, { ai_credit_naira: num(e.target.value) })} /></td>
            <td><input aria-label="AI requests per day" type="number" disabled={!canEdit} value={Number.isNaN(p.ai_daily_cap ?? NaN) ? '' : p.ai_daily_cap} onChange={(e) => set(i, { ai_daily_cap: num(e.target.value) })} /></td>
            <td><input aria-label="Storage in GB" type="number" disabled={!canEdit} value={Number.isNaN(p.storage_gb) ? '' : p.storage_gb} onChange={(e) => set(i, { storage_gb: num(e.target.value) })} /></td>
            <td><input aria-label="On sale" type="checkbox" disabled={!canEdit} checked={p.active} onChange={(e) => set(i, { active: e.target.checked })} /></td>
          </tr>
        ))}
      </tbody></table>
      {canEdit && (
        <div className="row">
          <button className="btn" onClick={() => setDraft([...draft, { name: '', student_limit: 100, price_term: 0, price_year: 0, ai_credit_naira: 0, ai_daily_cap: 30, storage_gb: 1, active: true, sort: draft.length + 1 }])}>+ Add plan</button>
          <button className="btn primary" onClick={save}>Save changes</button>
        </div>
      )}
      <Msg text={msg} />
      {saved && !msg && <p role="status">Saved. New prices apply from each school's next billing date, and the public pricing reads from these plans.</p>}
      <p className="muted small">Plans are never deleted, because schools may be on them. Switch a plan off to stop selling it. AI credit resets each term. AI requests per day is the free daily cap (30/60/120 by plan size); past it, credit packs pay. Storage does not reset.</p>
      <PacksAndCommission canEdit={canEdit} />
      <AiUsageAdmin canEdit={canEdit} />
      <PackRequests canEdit={canEdit} />
      <PayoutRequests canEdit={canEdit} />
    </div>
  );
}

export function AuditLog() {
  const [rows, setRows] = useState<{ id: number; created_at: string; action: string; school_id: string | null; detail: unknown }[] | null>(null);
  const { list } = useSchools();
  useEffect(() => { supabase.from('audit_log').select('id,created_at,action,school_id,detail').order('created_at', { ascending: false }).limit(100).then(({ data }) => setRows(data ?? [])); }, []);
  if (!rows) return <p>Loading...</p>;
  const name = new Map((list ?? []).map((s) => [s.id, s.name]));
  return (
    <div className="card"><table className="table"><thead><tr><th>When</th><th>School</th><th>Action</th></tr></thead><tbody>
      {rows.map((r) => <tr key={r.id}><td>{new Date(r.created_at).toLocaleString('en-GB')}</td><td>{r.school_id ? name.get(r.school_id) ?? r.school_id : 'Platform'}</td><td>{actionLabel(r.action)}</td></tr>)}
      {rows.length === 0 && <tr><td colSpan={3}>Nothing recorded yet.</td></tr>}
    </tbody></table></div>
  );
}

export function AdminSection({ section }: { section: string }) {
  switch (section) {
    case 'Overview': return <Dashboard />;
    case 'Support tickets': return <SupportTickets />;
    case 'Billing payments': return <BillingPayments />;
    case 'Analytics': return <Analytics />;
    case 'Announcements': return <Announcements />;
    case 'Platform settings': return <PlatformSettings />;
    case 'Schools': return <Schools />;
    case 'Approvals': return <Approvals />;
    case 'Plans and billing': return <PlansAndBilling />;
    case 'Trials': return <Schools onlyTrials />;
    case 'Audit log': return <AuditLog />;
    default: return null;
  }
}

/** Packs (never expire) and our share of Paystack payments. The school pays Paystack's own fee. */
export function PacksAndCommission({ canEdit }: { canEdit: boolean }) {
  const [packs, setPacks] = useState<Pack[] | null>(null);
  const [pct, setPct] = useState('0');
  const [aiOn, setAiOn] = useState(false); const [aiPrice, setAiPrice] = useState('0'); const [subOn, setSubOn] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  useEffect(() => {
    supabase.from('packs').select('*').order('sort').then(({ data }) => setPacks((data ?? []) as Pack[]));
    supabase.from('platform_settings').select('value').eq('key', 'paystack_commission_percent').maybeSingle().then(({ data }) => { if (data) setPct(data.value); });
    supabase.from('platform_settings').select('value').eq('key', 'ai_enabled').maybeSingle().then(({ data }) => { if (data) setAiOn(data.value === 'true'); });
    supabase.from('platform_settings').select('value').eq('key', 'paystack_subaccounts_on').maybeSingle().then(({ data }) => { if (data) setSubOn(data.value === 'true'); });
    supabase.from('platform_settings').select('value').eq('key', 'ai_price_per_1k_tokens').maybeSingle().then(({ data }) => { if (data) setAiPrice(data.value); });
  }, []);
  if (!packs) return <p>Loading...</p>;
  const set = (i: number, patch: Partial<Pack>) => setPacks(packs.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const n = (v: string) => (v === '' ? NaN : Number(v));
  async function save() {
    setOk(false);
    const bad = validateCommission(pct); if (bad) { setMsg(bad); return; }
    const badAi = validateAiPrice(aiPrice); if (badAi) { setMsg(badAi); return; }
    for (const p of packs!) { const problem = validatePack(p); if (problem) { setMsg(`${p.name || 'A pack'}: ${problem}`); return; } }
    const a = await supabase.from('packs').upsert(packs!.map((p, i) => ({ ...p, sort: i + 1 })));
    const b = await supabase.from('platform_settings').upsert({ key: 'paystack_commission_percent', value: pct.trim() });
    const c = await supabase.from('platform_settings').upsert([{ key: 'ai_enabled', value: aiOn ? 'true' : 'false' }, { key: 'ai_price_per_1k_tokens', value: aiPrice.trim() }, { key: 'paystack_subaccounts_on', value: subOn ? 'true' : 'false' }]);
    if (a.error || b.error || c.error) setMsg('Could not save. Only the super admin can change these.'); else { setMsg(null); setOk(true); }
  }
  return (
    <div className="two-col">
      <section className="card"><h3>Our share of Paystack payments</h3>
        <label>Percentage of each payment<input aria-label="Commission percentage" inputMode="decimal" disabled={!canEdit} value={pct} onChange={(e) => setPct(e.target.value)} /></label>
        <p className="muted small">The school pays Paystack's own fee. This is the share Gradeva keeps on subaccount payments.</p>
        <label className="check"><input type="checkbox" aria-label="Open Paystack subaccounts" disabled={!canEdit} checked={subOn} onChange={(e) => setSubOn(e.target.checked)} />Open Paystack subaccounts to schools</label>
        <p className="muted small">Leave this off until your CAC registration is done and your Paystack account is ready. Schools see "coming soon" while it is off.</p></section>
      <section className="card"><h3>AI helper</h3>
        <label className="check"><input type="checkbox" aria-label="Switch AI on" disabled={!canEdit} checked={aiOn} onChange={(e) => setAiOn(e.target.checked)} />Switch AI on for all schools</label>
        <label>Overflow price per 1,000 tokens (₦)<input aria-label="Overflow price per 1,000 tokens" inputMode="decimal" disabled={!canEdit} value={aiPrice} onChange={(e) => setAiPrice(e.target.value)} /></label>
        <p className="muted small">Free-first: Gemini Flash-Lite, then Gemma 4. Each school gets free AI requests daily by plan (30/60/120); past that, this price is charged from AI credit packs. Leave the price at 0 for no overflow. The Gemini key is a server secret (GEMINI_API_KEY), not here.</p></section>
      <section className="card"><h3>Packs (never expire)</h3>
        <table className="table"><thead><tr><th>Pack</th><th>Size</th><th>Price (₦)</th></tr></thead><tbody>
          {packs.map((p, i) => (
            <tr key={p.id ?? `p${i}`}>
              <td><input aria-label="Pack name" disabled={!canEdit} value={p.name} onChange={(e) => set(i, { name: e.target.value })} /><div className="muted small">{p.kind === 'ai' ? 'AI credit' : 'Storage'}</div></td>
              <td><input aria-label="Pack size" type="number" disabled={!canEdit} value={Number.isNaN(p.amount) ? '' : p.amount} onChange={(e) => set(i, { amount: n(e.target.value) })} /><div className="muted small">{p.kind === 'ai' ? '₦ of credit' : 'GB'}</div></td>
              <td><input aria-label="Pack price" type="number" disabled={!canEdit} value={Number.isNaN(p.price_naira) ? '' : p.price_naira} onChange={(e) => set(i, { price_naira: n(e.target.value) })} /></td>
            </tr>))}
        </tbody></table></section>
      {canEdit && <div className="row"><button className="btn primary" onClick={save}>Save packs, percentage and AI</button></div>}
      {msg && <p className="error" role="alert">{msg}</p>}{ok && !msg && <p role="status">Saved.</p>}
    </div>
  );
}


interface AiPlatformUsage { flash_used: number; flash_free: number; gemma_used: number; gemma_free: number; groq_used: number; groq_free: number; cached_today: number; cache_entries: number; schools: { name: string; slug: string; daily_cap: number; used: number; cached: number }[] }

/** Platform AI use today against the free quotas, with 80% / 100% alerts. */
export function AiUsageAdmin({ canEdit }: { canEdit: boolean }) {
  const [u, setU] = useState<AiPlatformUsage | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => { (async () => { try { const { data, error } = await supabase.rpc('ai_platform_usage'); if (!error && data) setU(data as AiPlatformUsage); } catch { /* usage panel is optional */ } })(); }, []);
  useEffect(() => { load(); }, [load]);
  if (!u) return null;
  const pct = (used: number, free: number) => free > 0 ? Math.round((used / free) * 100) : 0;
  const flashPct = pct(u.flash_used, u.flash_free);
  async function purge() {
    if (!window.confirm('Clear the shared AI library? Lesson notes and question sets will be drafted fresh next time.')) return;
    const { error } = await supabase.rpc('ai_cache_purge');
    setMsg(error ? 'Could not clear it. Only the super admin can.' : 'Shared AI library cleared.'); load();
  }
  return (
    <section className="card mt-16"><h3>AI usage today</h3>
      {flashPct >= 100 && <p role="alert" className="error">Flash-Lite free quota is finished for today ({u.flash_used} of {u.flash_free}). Schools are on the Gemma backup until it resets by 9am tomorrow. Consider paid billing.</p>}
      {flashPct >= 80 && flashPct < 100 && <p role="alert" className="notice">Flash-Lite free quota is at {flashPct}% ({u.flash_used} of {u.flash_free}). Past 95%, only report comments keep using it.</p>}
      <table className="table"><thead><tr><th>Model</th><th>Used today</th><th>Free per day</th></tr></thead><tbody>
        <tr><td>Gemini Flash-Lite</td><td>{u.flash_used}</td><td>{u.flash_free}</td></tr>
        <tr><td>Gemma 4 (backup)</td><td>{u.gemma_used}</td><td>{u.gemma_free.toLocaleString()}</td></tr>
        <tr><td>Groq (last resort)</td><td>{u.groq_used}</td><td>{u.groq_free}</td></tr>
        <tr><td>Shared library hits</td><td>{u.cached_today}</td><td>{u.cache_entries} saved drafts</td></tr>
      </tbody></table>
      <table className="table"><thead><tr><th>School</th><th>AI today</th><th>Library hits</th></tr></thead><tbody>
        {u.schools.map((sc) => <tr key={sc.slug}><td><strong>{sc.name}</strong></td><td>{sc.used} of {sc.daily_cap}</td><td>{sc.cached}</td></tr>)}
        {u.schools.length === 0 && <tr><td colSpan={3}>No schools yet.</td></tr>}
      </tbody></table>
      {canEdit && <div className="row"><button className="btn" onClick={purge}>Clear shared AI library</button><button className="btn" onClick={load}>Refresh</button></div>}
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}

/** Packs that schools asked for. Grant one only after the school has paid; the pack is then added to the school for good. */
export function PackRequests({ canEdit }: { canEdit: boolean }) {
  const [rows, setRows] = useState<{ id: string; created_at: string; schools: { name: string } | null; packs: { name: string; kind: string; amount: number; price_naira: number } | null }[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => { supabase.from('pack_requests').select('id,created_at,schools(name),packs(name,kind,amount,price_naira)').eq('status', 'requested').order('created_at').then(({ data }) => setRows((data ?? []) as never)); }, []);
  useEffect(() => { load(); }, [load]);
  async function decide(id: string, grant: boolean) {
    const { error } = await supabase.rpc('decide_pack_request', { p_request: id, p_grant: grant });
    setMsg(error ? 'That did not work. Only a super admin can decide.' : grant ? 'Pack added to the school.' : 'Request declined.'); load();
  }
  if (!rows) return null;
  return (
    <section className="card mt-16"><h3>Pack requests</h3>
      <table className="table"><thead><tr><th>School</th><th>Pack</th><th>Price</th><th /></tr></thead><tbody>
        {rows.map((r) => (
          <tr key={r.id}><td>{r.schools?.name ?? 'Unknown school'}</td><td>{r.packs?.name}<div className="muted small">{r.packs?.kind === 'storage' ? `${r.packs.amount} GB` : `${formatNaira(r.packs?.amount ?? 0)} AI credit`}</div></td><td>{formatNaira(r.packs?.price_naira ?? 0)}</td>
            <td className="row">{canEdit && <><button className="btn primary" onClick={() => decide(r.id, true)}>Add to school</button><button className="btn" onClick={() => decide(r.id, false)}>Decline</button></>}</td></tr>
        ))}
        {rows.length === 0 && <tr><td colSpan={4}>No packs are waiting.</td></tr>}
      </tbody></table>
      {msg && <p role="status">{msg}</p>}
      <p className="muted small">Add a pack only after the school has paid you. Adding it cannot be undone from here.</p>
    </section>
  );
}


/** Schools asking to be paid through a Paystack subaccount. Approving asks the bank who owns the account, then creates the subaccount at Paystack. */
export function PayoutRequests({ canEdit }: { canEdit: boolean }) {
  const [rows, setRows] = useState<{ school_id: string; bank_name: string; account_number: string; account_name: string; schools: { name: string } | null }[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null); const [ok, setOk] = useState<string | null>(null); const [mismatch, setMismatch] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const load = useCallback(() => { supabase.from('payout_accounts').select('school_id,bank_name,account_number,account_name,schools(name)').eq('status', 'requested').order('requested_at').then(({ data }) => setRows((data ?? []) as unknown as NonNullable<typeof rows>)); }, []);
  useEffect(() => { load(); }, [load]);
  async function act(school_id: string, action: 'approve' | 'reject', extra: Record<string, unknown> = {}) {
    setBusy(true); setMsg(null); setOk(null); setMismatch(null);
    const { data, error } = await supabase.functions.invoke('paystack-subaccount', { body: { action, school_id, ...extra } });
    setBusy(false);
    if (error || data?.error) { setMsg(data?.error ?? 'Could not do that. Try again.'); if (data?.bank_name) setMismatch(school_id); return; }
    setOk(action === 'approve' ? 'Approved. The school can now take payments through its subaccount.' : 'Rejected. The school was told why.'); load();
  }
  if (!rows) return null;
  return (
    <section className="card mt-16"><h3>Payout account requests</h3>
      <table className="table"><thead><tr><th>School</th><th>Bank</th><th>Account</th><th /></tr></thead><tbody>
        {rows.map((r) => (
          <tr key={r.school_id}><td><strong>{r.schools?.name}</strong></td><td>{r.bank_name}</td><td>{r.account_number}<div className="muted small">{r.account_name}</div></td>
            <td className="row">{canEdit && <>
              <button className="btn primary" disabled={busy} onClick={() => act(r.school_id, 'approve')}>Approve</button>
              {mismatch === r.school_id && <button className="btn" disabled={busy} onClick={() => act(r.school_id, 'approve', { override: true })}>Approve anyway</button>}
              <button className="btn" disabled={busy} onClick={() => { const reason = window.prompt('Why is this not approved? The school will see it.'); if (reason?.trim()) act(r.school_id, 'reject', { reason }); }}>Reject</button></>}</td></tr>
        ))}
        {rows.length === 0 && <tr><td colSpan={4}>No requests waiting.</td></tr>}
      </tbody></table>
      {msg && <p role="alert" className="error">{msg}</p>}{ok && <p role="status">{ok}</p>}
      <p className="muted small">Approving asks the bank who owns the account. If the name does not look like the school, you see it first and decide.</p>
    </section>
  );
}
