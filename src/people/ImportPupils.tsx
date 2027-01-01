import { useEffect, useState } from 'react';
import { fetchAll } from '../lib/fetchAll';
import { supabase } from '../lib/supabase';
import { Err, Field } from '../setup/shared';
import type { SchoolRow } from '../setup/shared';
import { fileToCsv } from '../lib/spreadsheet';
import { firstRowCells, mapHeader, parseStudentCsv, STUDENT_TEMPLATE, type PupilColumns } from '../setup/logic';
import { CredentialTable, type Cred } from './Credentials';
import { duplicateAdmissions, nextAdmissionNo } from './logic';
import { makeLogins } from './api';

export function ImportPupils({ school }: { school: Pick<SchoolRow, 'id'> }) {
  const [text, setText] = useState('');
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [existing, setExisting] = useState<string[]>([]);
  const [imported, setImported] = useState<{ parents: string[]; students: string[] } | null>(null);
  const [creds, setCreds] = useState<Cred[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.from('classes').select('id,name').eq('school_id', school.id).then(({ data }) => setClasses(data ?? []));
    fetchAll((a, b) => supabase.from('students').select('admission_no').eq('school_id', school.id).order('id').range(a, b)).then((data) => setExisting(data.map((r: { admission_no: string }) => r.admission_no))).catch(() => setError('Could not load the existing admission numbers, so duplicates cannot be checked. Check your connection and reload before importing.'));
  }, [school.id, imported]);

  const headers = firstRowCells(text);
  const recognised = headers.length > 0 && mapHeader(headers) !== null;
  const [pick, setPick] = useState<Partial<Record<keyof PupilColumns, number>>>({});
  const [hasHeader, setHasHeader] = useState(true);
  const manual = !recognised && pick.name !== undefined && pick.class !== undefined && pick.parentPhone !== undefined
    ? { columns: { name: pick.name, class: pick.class, parentPhone: pick.parentPhone, parentName: pick.parentName ?? -1, admission: pick.admission ?? -1 }, hasHeader } : undefined;
  const auto = parseStudentCsv(text, classes.map((c) => c.name));
  // Unreadable headings AND the template order does not fit: ask which column is which instead of showing a wrong guess.
  const needsMapping = !recognised && text.trim() !== '' && (auto.problems.length > 0 || auto.rows.length === 0);
  const parsed = manual ? parseStudentCsv(text, classes.map((c) => c.name), manual) : needsMapping ? { rows: [], problems: [] } : auto;
  const dups = duplicateAdmissions(parsed.rows, existing);

  async function importAll() {
    setBusy(true); setError(null);
    const parents = [...new Map(parsed.rows.map((r) => [r.parentPhone, { school_id: school.id, phone: r.parentPhone, full_name: r.parentName }])).values()];
    const pr = await supabase.from('parents').upsert(parents, { onConflict: 'school_id,phone' }).select('id,phone');
    if (pr.error) { setError('Could not save the parents.'); setBusy(false); return; }
    const taken = [...existing];
    const year = new Date().getFullYear();
    const classId = new Map(classes.map((c) => [c.name, c.id]));
    const studs = parsed.rows.map((r) => {
      const admission_no = r.admissionNo.trim() || nextAdmissionNo(taken, year);
      taken.push(admission_no);
      return { school_id: school.id, full_name: r.name, class_id: classId.get(r.className)!, admission_no, date_of_birth: r.dob ?? null };
    });
    const sr = await supabase.from('students').insert(studs).select('id,admission_no');
    if (sr.error) { setError('Could not save the pupils. Please check the list and try again.'); setBusy(false); return; }
    const pid = new Map((pr.data ?? []).map((p: { id: string; phone: string }) => [p.phone, p.id]));
    const byAdm = new Map((sr.data ?? []).map((s: { id: string; admission_no: string }) => [s.admission_no, s.id]));
    const links = studs.map((s, i) => ({ school_id: school.id, student_id: byAdm.get(s.admission_no)!, parent_id: pid.get(parsed.rows[i].parentPhone)! }));
    const lr = await supabase.from('student_parents').insert(links);
    if (lr.error) setError('The pupils were saved but linking them to their parents failed. Open each pupil and add the parent.');
    setImported({ parents: (pr.data ?? []).map((p: { id: string }) => p.id), students: (sr.data ?? []).map((s: { id: string }) => s.id) });
    setBusy(false);
  }

  async function logins(kind: 'parent' | 'student', ids: string[]) {
    setBusy(true);
    const r = await makeLogins('create', kind, school.id, ids);
    setBusy(false);
    if (r.error) setError(r.error); else setCreds([...creds, ...r.creds]);
  }

  return (
    <div className="step">
      <p className="muted">Paste your list or choose an Excel (.xlsx) or CSV file. We find the sheet with your pupils and match the columns by their headings, in any order: pupil name, class, parent name, parent phone, and admission number (optional).</p>
      <a className="btn" download="pupils-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(STUDENT_TEMPLATE)}`}>Download template</a>
      <Field id="file" label="Excel (.xlsx) or CSV file"><input id="file" type="file" accept=".xlsx,.csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setText(await fileToCsv(f)); setPick({}); setHasHeader(true); setError(null); } catch { setError('We could not read that file. Save it as .xlsx or .csv and try again.'); } }} /></Field>
      <Field id="paste" label="Or paste your list"><textarea id="paste" rows={6} value={text} onChange={(e) => { setText(e.target.value); setPick({}); }} /></Field>
      {needsMapping && (
        <div className="card" role="group" aria-label="Match your columns">
          <h3>Match your columns</h3>
          <p className="muted">We could not tell which column is which from your headings. Choose the right column for each. The first three are needed.</p>
          {([['name', 'Pupil name'], ['class', 'Class'], ['parentPhone', 'Parent phone'], ['parentName', 'Parent name'], ['admission', 'Admission number (optional)']] as [keyof PupilColumns, string][]).map(([f, label]) => (
            <label key={f}>{label}
              <select aria-label={label} value={pick[f] ?? ''} onChange={(e) => setPick({ ...pick, [f]: e.target.value === '' ? undefined : Number(e.target.value) })}>
                <option value="">{f === 'admission' || f === 'parentName' ? 'None' : 'Choose a column'}</option>
                {headers.map((h, i) => <option key={i} value={i}>{`Column ${String.fromCharCode(65 + (i % 26))}: ${h || '(empty)'}`}</option>)}</select></label>))}
          <label className="check"><input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} />The first row holds headings, not a pupil</label>
        </div>
      )}
      {text && (manual || !needsMapping) && (
        <div className="notice">
          <p><strong>{parsed.rows.length}</strong> ready, <strong>{parsed.problems.length}</strong> need fixing.</p>
          <ul>
            {parsed.problems.slice(0, 8).map((p) => <li key={p.line}>Line {p.line}: {p.message}</li>)}
            {dups.map((d) => <li key={d}>Admission number {d} is repeated or already used.</li>)}
          </ul>
        </div>
      )}
      <div className="row">
        <button type="button" className="btn primary" onClick={importAll} disabled={busy || !parsed.rows.length || parsed.problems.length > 0 || dups.length > 0 || Boolean(imported)}>
          {busy ? 'Working...' : `Import ${parsed.rows.length} pupils`}
        </button>
        {imported && <button type="button" className="btn" onClick={() => logins('parent', imported.parents)} disabled={busy}>Create parent logins</button>}
        {imported && <button type="button" className="btn" onClick={() => logins('student', imported.students)} disabled={busy}>Create student PINs</button>}
      </div>
      {imported && <p role="status">Imported {imported.students.length} pupils.</p>}
      <Err msg={error} />
      <CredentialTable title="New logins" creds={creds} />
    </div>
  );
}
