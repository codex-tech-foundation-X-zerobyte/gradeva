import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from '../lib/supabase';
import { AuthShell } from '../pages/Brand';
import { Captcha, captchaOn } from '../components/Captcha';
import { friendlyApplyError, validateApplication, type ApplyForm } from './logic';

const EMPTY: ApplyForm = { child: '', dob: '', className: '', parent: '', phone: '', note: '' };

/** The school's public admission form. Parents need no account. */
export function ApplyPage() {
  const { school, slug } = useSchool();
  const [info, setInfo] = useState<{ name: string; admissions_open: boolean; classes: string[] } | null | undefined>(undefined);
  const [f, setF] = useState<ApplyForm>(EMPTY); const [trap, setTrap] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [done, setDone] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null); const [captchaKey, setCaptchaKey] = useState(0);
  useEffect(() => { if (!slug) return; supabase.rpc('get_apply_info', { p_slug: slug }).then(({ data }) => setInfo(((data as { name: string; admissions_open: boolean; classes: string[] }[] | null) ?? [])[0] ?? null)); }, [slug]);
  const set = (k: keyof ApplyForm) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function send(e: FormEvent) {
    e.preventDefault(); setErr(null);
    const bad = validateApplication(f); if (bad) { setErr(bad); return; }
    if (trap) { setDone(true); return; } // a robot filled the hidden box: pretend it worked and send nothing
    if (captchaOn && !captcha) { setErr('Please complete the security check first.'); return; }
    setBusy(true);
    // The form goes through a server function that checks the security check, not straight to the database.
    let message: string | undefined;
    try {
      const { data, error } = await supabase.functions.invoke('submit-application', { body: { slug, child: f.child.trim(), dob: f.dob || null, class_wanted: f.className.trim(), parent: f.parent.trim(), phone: f.phone, note: f.note.trim() || null, captcha } });
      if (error) { const body = await (error as { context?: Response }).context?.json?.().catch(() => null) as { error?: string } | null; message = body?.error ?? error.message; }
      else if (data?.error) message = data.error;
    } catch { message = 'network'; }
    setBusy(false);
    if (message) { setErr(friendlyApplyError(message)); setCaptchaKey((k) => k + 1); } else setDone(true);
  }
  const title = school?.name ?? info?.name ?? 'Admission';
  if (info === undefined) return <AuthShell title={title} subtitle="Admission"><p>Loading...</p></AuthShell>;
  if (!info || !info.admissions_open) return <AuthShell title={title} subtitle="Admission"><p>This school is not taking applications online right now. Please contact the school directly.</p><p className="small links"><Link to="/">Back</Link></p></AuthShell>;
  if (done) return <AuthShell title={title} subtitle="Application received"><p role="status">Thank you. The school has your application and will call you on the number you gave.</p><p className="small links"><Link to="/">Back</Link></p></AuthShell>;
  return (
    <AuthShell title={title} subtitle="Apply for admission. It takes two minutes.">
      <form onSubmit={send} noValidate>
        <label>Child's full name<input autoComplete="off" value={f.child} onChange={set('child')} maxLength={100} /></label>
        <label>Date of birth (optional)<input type="date" value={f.dob} onChange={set('dob')} /></label>
        <label>Class applying for
          {info.classes.length > 0 ? <select value={f.className} onChange={set('className')}><option value="">Choose a class</option>{info.classes.map((c) => <option key={c} value={c}>{c}</option>)}</select> : <input value={f.className} onChange={set('className')} maxLength={40} />}</label>
        <label>Parent's name<input autoComplete="name" value={f.parent} onChange={set('parent')} maxLength={100} /></label>
        <label>Phone number<input type="tel" inputMode="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} placeholder="08031234567" /></label>
        <label>Anything we should know (optional)<textarea value={f.note} onChange={set('note')} maxLength={500} rows={3} /></label>
        <div aria-hidden="true" className="hp"><label>Website<input tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} /></label></div>
        <Captcha onToken={setCaptcha} resetKey={captchaKey} />
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn primary" disabled={busy}>{busy ? 'Sending...' : 'Send application'}</button>
      </form>
    </AuthShell>
  );
}
