import { useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { localDate, daysAgo, type Mark } from '../attendance/logic';
import { loadAdjustments, loadFeeItems, loadInfo, loadKids, loadPayments, loadSnapshots } from '../fees/api';
import { balances, lagosDay } from '../fees/logic';
import { fetchAll } from '../lib/fetchAll';
import { ROLE_LABEL, type WorkspaceKey } from '../lib/roles';
import { supabase } from '../lib/supabase';
import { loadStudents } from '../people/api';
import { loadClasses, loadScores, loadSubjects, loadTerm } from '../results/api';
import { toCsv } from '../results/logic';
import { applicationsReport, attendanceByClass, balancesByClass, collectionReport, debtors, discountsReport, leftPupils, promotionList, pupilList, subjectAnalysis, reportsFor, scoresMissing, staffList, type Report, type ReportId } from './logic';

const METHOD: Record<string, string> = { transfer: 'Bank transfer', cash: 'Cash', pos: 'POS', paystack: 'Paystack' };
const NO_TERM = 'Set the current session and term in School settings first.';

export interface Filters { className: string; day: string; from: string; to: string; passMark: string; core: boolean }

async function feeData(schoolId: string) {
  const info = await loadInfo(schoolId);
  const session = info?.current_session, term = info?.current_term;
  const [kids, pays, items, adjs, snaps] = await Promise.all([loadKids(schoolId), loadPayments(schoolId), session && term ? loadFeeItems(schoolId, session, term) : Promise.resolve([]), session && term ? loadAdjustments(schoolId, session, term) : Promise.resolve([]), session && term ? loadSnapshots(schoolId, session, term) : Promise.resolve([])]);
  const current = pays.filter((p) => p.session === session && p.term === term);
  return { hasTerm: Boolean(session && term), kids, pays, adjs, rows: balances(kids.map((k) => ({ id: k.id, section: k.section })), items, current, adjs, snaps) };
}

/** Builds one report from the database. Each report reads only what it needs. */
export async function buildReport(id: ReportId, schoolId: string, f: Filters): Promise<Report | string> {
  switch (id) {
    case 'subjects': {
      const term = await loadTerm(schoolId);
      if (!term) return NO_TERM;
      const [students, scores, classes] = await Promise.all([loadStudents(schoolId), loadScores(schoolId, term), loadClasses(schoolId)]);
      return subjectAnalysis(students, scores.filter((x) => x.status === 'approved'), classes, Number(f.passMark) || 0);
    }
    case 'promotion': case 'missing': {
      const term = await loadTerm(schoolId);
      if (!term) return NO_TERM;
      const [students, scores, classes] = await Promise.all([loadStudents(schoolId), loadScores(schoolId, term), loadClasses(schoolId)]);
      if (id === 'promotion') return promotionList(students, scores.filter((x) => x.status === 'approved'), { passMark: Number(f.passMark) || 0, mustPass: f.core ? ['English', 'Maths'] : [] }, f.className);
      const [subjects, assigns, members] = await Promise.all([loadSubjects(schoolId), supabase.from('teacher_assignments').select('class_id,subject,user_id').eq('school_id', schoolId), supabase.from('members').select('user_id,full_name').eq('school_id', schoolId)]);
      const names = new Map(((members.data ?? []) as { user_id: string; full_name: string | null }[]).map((m) => [m.user_id, m.full_name ?? 'Unnamed']));
      return scoresMissing(students, scores, classes, subjects, (assigns.data ?? []) as { class_id: string; subject: string | null; user_id: string }[], (uid) => names.get(uid) ?? 'Unnamed');
    }
    case 'pupils': return pupilList(await loadStudents(schoolId), f.className);
    case 'left': return leftPupils(await loadStudents(schoolId));
    case 'staff': {
      const { data } = await supabase.from('members').select('full_name,role,active').eq('school_id', schoolId).order('full_name');
      return staffList((data ?? []) as { full_name: string | null; role: string; active: boolean }[], (r) => ROLE_LABEL[r as WorkspaceKey] ?? r);
    }
    case 'applications': {
      const { data } = await supabase.from('applications').select('child_name,class_wanted,parent_name,parent_phone,status,created_at').eq('school_id', schoolId).in('status', ['new', 'waitlist']);
      return applicationsReport((data ?? []) as Parameters<typeof applicationsReport>[0]);
    }
    case 'attendance': {
      const [classes, marks] = await Promise.all([loadClasses(schoolId), fetchAll((a, b) => supabase.from('attendance').select('id,class_id,status').eq('school_id', schoolId).gte('day', f.from).lte('day', f.to).order('id').range(a, b))]);
      return attendanceByClass(marks as { class_id: string; status: Mark }[], (cid) => classes.find((c) => c.id === cid)?.name ?? 'Unknown class', f.from, f.to);
    }
    default: {
      const d = await feeData(schoolId);
      const nameOf = (sid: string) => d.kids.find((k) => k.id === sid)?.full_name ?? 'Unknown pupil';
      if (id === 'collection') return collectionReport(d.pays, f.day, nameOf, (m) => METHOD[m] ?? m);
      if (!d.hasTerm) return NO_TERM;
      if (id === 'debtors') return debtors(d.kids, d.rows, f.className);
      if (id === 'balances') return balancesByClass(d.kids, d.rows);
      return discountsReport(d.adjs, nameOf);
    }
  }
}

export function csvName(title: string): string { return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.csv'; }

export function ReportsCentre({ role }: { role: string }) {
  const groups = reportsFor(role);
  const { school } = useSchool();
  const [open, setOpen] = useState<ReportId | null>(null);
  const [f, setF] = useState<Filters>({ className: '', day: lagosDay(new Date().toISOString()), from: daysAgo(30), to: localDate(), passMark: '50', core: true });
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [report, setReport] = useState<Report | string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (school) loadClasses(school.id).then(setClasses).catch(() => setClasses([])); }, [school]);
  useEffect(() => {
    if (!school || !open) return;
    let live = true; setReport(null); setError(null);
    buildReport(open, school.id, f).then((r) => { if (live) setReport(r); }).catch(() => { if (live) setError('Could not load this report. Check your connection and try again.'); });
    return () => { live = false; };
  }, [school, open, f]);

  const item = groups.flatMap((g) => g.items).find((i) => i.id === open);
  function download(r: Report) {
    const csv = toCsv([r.head, ...r.rows, ...(r.foot ? [r.foot] : [])]);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = csvName(r.title); a.click(); URL.revokeObjectURL(a.href);
  }

  return (
    <div>
      <div className="two-col no-print" style={{ marginTop: 0, gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))' }}>
        {groups.map((g) => (
          <section key={g.group} className="card"><h3>{g.group}</h3>
            {g.items.map((i) => <p key={i.id} style={{ margin: '6px 0' }}><button className="linkish" aria-pressed={open === i.id} style={open === i.id ? { textDecoration: 'none', fontWeight: 700 } : undefined} onClick={() => setOpen(i.id)}>{i.label}</button></p>)}
          </section>
        ))}
      </div>
      {item && (
        <div style={{ marginTop: 16 }}>
          <div className="row no-print">
            {item.classFilter && <select aria-label="Class" value={f.className} onChange={(e) => setF({ ...f, className: e.target.value })} style={{ maxWidth: 220 }}><option value="">All classes</option>{classes.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}</select>}
            {item.passFilter && <label>Pass mark<input aria-label="Pass mark" inputMode="numeric" value={f.passMark} onChange={(e) => setF({ ...f, passMark: e.target.value.replace(/\D/g, '').slice(0, 3) })} style={{ maxWidth: 90 }} /></label>}
            {item.ruleFilter && <><label>Pass mark<input aria-label="Pass mark" inputMode="numeric" value={f.passMark} onChange={(e) => setF({ ...f, passMark: e.target.value.replace(/\D/g, '').slice(0, 3) })} style={{ maxWidth: 90 }} /></label><label className="check"><input type="checkbox" checked={f.core} onChange={(e) => setF({ ...f, core: e.target.checked })} />Must also pass English and Maths</label></>}
            {item.dayFilter && <input aria-label="Day" type="date" value={f.day} max={localDate()} onChange={(e) => e.target.value && setF({ ...f, day: e.target.value })} style={{ maxWidth: 190 }} />}
            {item.rangeFilter && <><input aria-label="From" type="date" value={f.from} max={f.to} onChange={(e) => e.target.value && setF({ ...f, from: e.target.value })} style={{ maxWidth: 190 }} /><input aria-label="To" type="date" value={f.to} min={f.from} max={localDate()} onChange={(e) => e.target.value && setF({ ...f, to: e.target.value })} style={{ maxWidth: 190 }} /></>}
            {typeof report === 'object' && report && <><button className="btn gold" onClick={() => window.print()}>Print</button><button className="btn" onClick={() => download(report)}>Download CSV</button></>}
          </div>
          {error && <p role="alert" className="error">{error}</p>}
          {report === null && !error && <p>Loading...</p>}
          {typeof report === 'string' && <p className="notice">{report}</p>}
          {report && typeof report === 'object' && (
            <section className="card sheet"><h3>{school?.name}: {report.title}</h3>
              <div className="table-wrap"><table className="table"><thead><tr>{report.head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>
                {report.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}
                {report.rows.length === 0 && <tr><td colSpan={report.head.length}>Nothing to show for this report.</td></tr>}
                {report.foot && <tr>{report.foot.map((c, j) => <td key={j}><strong>{c}</strong></td>)}</tr>}
              </tbody></table></div>
              <p className="muted small">Printed {new Date().toLocaleDateString('en-GB')}. Pupils who have left stay in money reports so unpaid fees never disappear.</p>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
