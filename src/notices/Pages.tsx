import { useEffect, useState, type FormEvent } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { loadClasses, type ClassLite } from '../results/api';

type Notice = { id: string; title: string; body: string; class_id: string | null; created_at: string };

export function NoticesPage({ canWrite }: { canWrite: boolean }) {
  const { school } = useSchool();
  const [list, setList] = useState<Notice[] | null>(null);
  const [classes, setClasses] = useState<ClassLite[]>([]);
  const [f, setF] = useState({ title: '', body: '', classId: '' });
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = async () => {
    const { data } = await supabase.from('notices').select('id,title,body,class_id,created_at').eq('school_id', school!.id).order('created_at', { ascending: false }).limit(30);
    setList((data ?? []) as Notice[]);
  };
  useEffect(() => { load(); if (canWrite) loadClasses(school!.id).then(setClasses); }, [school, canWrite]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (f.title.trim().length < 3 || !f.body.trim()) { setError('Write a title and a message.'); return; }
    const r = await supabase.from('notices').insert({ school_id: school!.id, title: f.title.trim(), body: f.body.trim(), class_id: f.classId || null });
    if (r.error) { setError('Could not send the notice.'); return; }
    setError(null); setNote('Sent. Parents and pupils are notified in the app.'); setF({ title: '', body: '', classId: '' }); load();
  }

  if (!list) return <p>Loading...</p>;
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {canWrite && (
        <form className="card" onSubmit={send} noValidate style={{ maxWidth: 680 }}><h3>New notice</h3>
          <label htmlFor="nt">Title</label><input id="nt" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <label htmlFor="nb">Message</label><textarea id="nb" rows={4} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
          <label htmlFor="na">Send to</label><select id="na" value={f.classId} onChange={(e) => setF({ ...f, classId: e.target.value })}><option value="">All parents and pupils</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name} only</option>)}</select>
          <Err msg={error} />{note && <p role="status">{note}</p>}
          <button className="btn primary" style={{ marginTop: 12 }}>Send notice</button></form>
      )}
      <div className="card"><h3>Notices</h3>
        {list.map((n) => <div key={n.id} style={{ padding: '10px 0', borderBottom: '1px solid var(--line)' }}><strong>{n.title}</strong><div className="muted small">{new Date(n.created_at).toLocaleDateString('en-GB')}</div><p style={{ margin: '6px 0 0' }}>{n.body}</p></div>)}
        {list.length === 0 && <p className="muted">No notices yet.</p>}
      </div>
    </div>
  );
}
