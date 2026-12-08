import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ROOT_DOMAIN, supabase } from '../lib/supabase';
import { schoolUrl, type AppKey } from '../lib/tenant';
import { AuthShell } from './Brand';

interface Found { name: string; slug: string; state: string }
const WHO: [AppKey, string][] = [['staff', 'I am staff'], ['parent', 'I am a parent'], ['student', 'I am a student']];

/** One way in for everyone: type part of the school's name, pick it, say who you are. */
export function FindSchool() {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found[]>([]);
  const [searched, setSearched] = useState(false);
  const [pick, setPick] = useState<Found | null>(null);

  useEffect(() => {
    if (pick || q.trim().length < 2) { setFound([]); setSearched(false); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc('search_schools', { p_q: q });
      setFound((data ?? []) as Found[]); setSearched(true);
    }, 300);
    return () => clearTimeout(t);
  }, [q, pick]);

  return (
    <AuthShell title="Log in" subtitle={pick ? pick.name : 'Find your school by its name.'}>
      {!pick ? (
        <>
          <p className="muted small">Step 1 of 2 — find your school, then choose who you are.</p>
          <div className="field">
            <label htmlFor="sq">School name</label>
            <input id="sq" autoFocus autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Start typing your school's name" aria-describedby="sq-help" />
            <p id="sq-help" className="small muted">Type at least 2 letters of your school’s name.</p>
          </div>
          {searched && found.length > 0 && (
            <p className="small muted" role="status">{found.length} {found.length === 1 ? 'school' : 'schools'} found. Pick yours below.</p>
          )}
          <ul className="choose" aria-live="polite">
            {found.map((s) => <li key={s.slug} style={{ listStyle: 'none' }}><button className="btn" style={{ width: '100%', textAlign: 'left' }} onClick={() => setPick(s)}><strong>{s.name}</strong><br /><span className="muted small">{s.state}</span></button></li>)}
          </ul>
          {searched && found.length === 0 && (
            <div className="notice" role="status">
              <p><strong>No school found with that name.</strong></p>
              <p>Check the spelling, or ask your school for its Gradeva link. If your school is not on Gradeva yet, it can register below and try it free for 30 days.</p>
            </div>
          )}
          <p className="small links"><Link to="/">Back to home</Link><Link to="/register">Register a school</Link></p>
        </>
      ) : (
        <>
          <p className="muted small">Step 2 of 2 — choose who you are at {pick.name}.</p>
          <div className="choose">{WHO.map(([app, label]) => <a key={app} href={schoolUrl(pick.slug, app, ROOT_DOMAIN, window.location)}><strong>{label}</strong></a>)}</div>
          <p><button className="btn" onClick={() => setPick(null)}>Not this school — search again</button></p>
        </>
      )}
    </AuthShell>
  );
}
