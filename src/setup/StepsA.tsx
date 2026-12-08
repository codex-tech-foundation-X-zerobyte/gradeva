import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Err, Field, Nav, type StepProps } from './shared';
import { buildClasses, SECTIONS, STANDARD_SUBJECTS, validateGrading, type Grading, type Section } from './logic';

export function Branding({ school, refresh, next }: StepProps) {
  const [primary, setPrimary] = useState(school.brand_primary);
  const [accent, setAccent] = useState(school.brand_accent);
  const [motto, setMotto] = useState(school.motto ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File | undefined) {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 1_048_576) {
      setError('Use a PNG, JPG or WebP image under 1 MB.'); return;
    }
    const path = `${school.id}/logo-${Date.now()}.${file.type.split('/')[1]}`;
    const up = await supabase.storage.from('school-assets').upload(path, file, { contentType: file.type });
    if (up.error) { setError('The logo could not be uploaded.'); return; }
    const url = supabase.storage.from('school-assets').getPublicUrl(path).data.publicUrl;
    await supabase.from('schools').update({ logo_url: url }).eq('id', school.id);
    await refresh(); setError(null);
  }

  async function save() {
    setBusy(true);
    const r = await supabase.from('schools').update({ brand_primary: primary, brand_accent: accent, motto: motto || null }).eq('id', school.id);
    setBusy(false);
    if (r.error) setError('Could not save. Please try again.'); else { await refresh(); next(); }
  }

  return (
    <div className="step">
      <Field id="logo" label="School logo (PNG, JPG or WebP, under 1 MB)">
        <input id="logo" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => upload(e.target.files?.[0])} />
      </Field>
      {school.logo_url && <img src={school.logo_url} alt="Your logo" style={{ height: 56 }} />}
      <div className="two">
        <Field id="primary" label="Main colour"><input id="primary" type="color" value={primary} onChange={(e) => setPrimary(e.target.value)} /></Field>
        <Field id="accent" label="Accent colour"><input id="accent" type="color" value={accent} onChange={(e) => setAccent(e.target.value)} /></Field>
      </div>
      <Field id="motto" label="School motto"><input id="motto" value={motto} onChange={(e) => setMotto(e.target.value)} /></Field>
      <Err msg={error} />
      <Nav onNext={save} busy={busy} />
    </div>
  );
}

export function ClassesAndTerms({ school, refresh, next, back }: StepProps) {
  const [sections, setSections] = useState<Section[]>(school.type === 'secondary' ? ['jss', 'ss'] : school.type === 'all' ? ['nursery', 'primary', 'jss', 'ss'] : ['nursery', 'primary']);
  const [arms, setArms] = useState('');
  const [session, setSession] = useState(school.current_session ?? '');
  const [term, setTerm] = useState(school.current_term ?? 1);
  const [starts, setStarts] = useState(school.term_starts ?? '');
  const [ends, setEnds] = useState(school.term_ends ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = (s: Section) => setSections(sections.includes(s) ? sections.filter((x) => x !== s) : [...sections, s]);

  async function save() {
    if (!/^\d{4}\/\d{4}$/.test(session)) { setError('Write the session like 2026/2027.'); return; }
    if (starts && ends && ends < starts) { setError('The term cannot end before it starts.'); return; }
    setBusy(true);
    const rows = buildClasses(sections, arms.split(',')).map((c) => ({ ...c, school_id: school.id }));
    const a = await supabase.from('classes').upsert(rows, { onConflict: 'school_id,name' });
    const b = await supabase.from('schools').update({ current_session: session, current_term: term, term_starts: starts || null, term_ends: ends || null }).eq('id', school.id);
    setBusy(false);
    if (a.error || b.error) setError('Could not save. Please try again.'); else { await refresh(); next(); }
  }

  return (
    <div className="step">
      <fieldset><legend>Sections your school runs</legend>
        {SECTIONS.map((s) => (
          <label key={s.key} className="check"><input type="checkbox" checked={sections.includes(s.key)} onChange={() => toggle(s.key)} /> {s.label}</label>
        ))}
      </fieldset>
      <Field id="arms" label="Arms or streams, separated by commas (for example A, B). Leave empty if there are none."><input id="arms" value={arms} onChange={(e) => setArms(e.target.value)} /></Field>
      <div className="two">
        <Field id="session" label="Session"><input id="session" placeholder="2026/2027" value={session} onChange={(e) => setSession(e.target.value)} /></Field>
        <Field id="term" label="Current term">
          <select id="term" value={term} onChange={(e) => setTerm(Number(e.target.value))}><option value={1}>First term</option><option value={2}>Second term</option><option value={3}>Third term</option></select>
        </Field>
        <Field id="starts" label="Term starts"><input id="starts" type="date" value={starts} onChange={(e) => setStarts(e.target.value)} /></Field>
        <Field id="ends" label="Term ends"><input id="ends" type="date" value={ends} onChange={(e) => setEnds(e.target.value)} /></Field>
      </div>
      <Err msg={error} />
      <Nav back={back} onNext={save} busy={busy} disabled={sections.length === 0} />
    </div>
  );
}

export function Subjects({ school, next, back }: StepProps) {
  const [lists, setLists] = useState<Partial<Record<Section, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const cls = await supabase.from('classes').select('section').eq('school_id', school.id);
      const subs = await supabase.from('subjects').select('section,name').eq('school_id', school.id);
      const present = new Set<string>((cls.data ?? []).map((c: { section: string }) => c.section));
      const next: Partial<Record<Section, string>> = {};
      for (const s of SECTIONS) if (present.has(s.key)) {
        const mine = (subs.data ?? []).filter((r: { section: string }) => r.section === s.key).map((r: { name: string }) => r.name);
        next[s.key] = (mine.length ? mine : STANDARD_SUBJECTS[s.key]).join('\n');
      }
      setLists(next);
    })();
  }, [school.id]);

  async function save() {
    setBusy(true);
    for (const s of SECTIONS) {
      const text = lists[s.key];
      if (text === undefined) continue;
      const names = [...new Set(text.split('\n').map((n) => n.trim()).filter(Boolean))];
      const del = await supabase.from('subjects').delete().eq('school_id', school.id).eq('section', s.key);
      const ins = names.length ? await supabase.from('subjects').insert(names.map((name) => ({ school_id: school.id, section: s.key, name }))) : null;
      if (del.error || ins?.error) { setError('Could not save. Please try again.'); setBusy(false); return; }
    }
    setBusy(false); next();
  }

  const shown = SECTIONS.filter((s) => lists[s.key] !== undefined);
  return (
    <div className="step">
      <p className="muted">We started from the standard list. Put one subject on each line and edit freely.</p>
      {shown.length === 0 && <p>Add your classes in the previous step first.</p>}
      {shown.map((s) => (
        <Field key={s.key} id={`sub-${s.key}`} label={s.label}>
          <textarea id={`sub-${s.key}`} rows={8} value={lists[s.key]} onChange={(e) => setLists({ ...lists, [s.key]: e.target.value })} />
        </Field>
      ))}
      <Err msg={error} />
      <Nav back={back} onNext={save} busy={busy} />
    </div>
  );
}

export function GradingStep({ school, refresh, next, back }: StepProps) {
  const [g, setG] = useState<Grading>(school.grading);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setBand = (i: number, patch: Partial<Grading['bands'][number]>) => setG({ ...g, bands: g.bands.map((b, j) => (j === i ? { ...b, ...patch } : b)) });

  async function save() {
    const problem = validateGrading(g);
    if (problem) { setError(problem); return; }
    setBusy(true);
    const r = await supabase.from('schools').update({ grading: g }).eq('id', school.id);
    setBusy(false);
    if (r.error) setError('Could not save. Please try again.'); else { await refresh(); next(); }
  }

  return (
    <div className="step">
      <div className="two">
        <Field id="ca" label="Continuous assessment (out of)"><input id="ca" type="number" value={g.ca} onChange={(e) => setG({ ...g, ca: Number(e.target.value) })} /></Field>
        <Field id="exam" label="Exam (out of)"><input id="exam" type="number" value={g.exam} onChange={(e) => setG({ ...g, exam: Number(e.target.value) })} /></Field>
        <Field id="pass" label="Pass mark"><input id="pass" type="number" value={g.pass} onChange={(e) => setG({ ...g, pass: Number(e.target.value) })} /></Field>
      </div>
      <div className="table-wrap"><table className="table"><thead><tr><th>Grade</th><th>From score</th><th>Remark</th></tr></thead><tbody>
        {g.bands.map((b, i) => (
          <tr key={i}>
            <td><input aria-label={`Grade ${i + 1}`} value={b.grade} onChange={(e) => setBand(i, { grade: e.target.value })} /></td>
            <td><input aria-label={`From score ${b.grade}`} type="number" value={b.min} onChange={(e) => setBand(i, { min: Number(e.target.value) })} /></td>
            <td><input aria-label={`Remark ${b.grade}`} value={b.remark} onChange={(e) => setBand(i, { remark: e.target.value })} /></td>
          </tr>
        ))}
      </tbody></table></div>
      <Err msg={error} />
      <Nav back={back} onNext={save} busy={busy} />
    </div>
  );
}
