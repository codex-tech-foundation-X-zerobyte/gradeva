import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { supabase } from '../lib/supabase';

type N = { id: string; title: string; body: string | null; link: string | null; created_at: string; read_at: string | null };

/** The bell in every workspace. Checks for new notifications every minute and when the page comes back into view. */
export function NotificationBell() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<N[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.from('notifications').select('id,title,body,link,created_at,read_at').order('created_at', { ascending: false }).limit(20);
    setItems((data ?? []) as N[]);
  }, []);
  useEffect(() => {
    if (!session) return;
    load();
    const t = setInterval(load, 60_000);
    const vis = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [session, load]);

  const unread = items.filter((i) => !i.read_at).length;
  async function openItem(n: N) {
    if (!n.read_at) await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id);
    setOpen(false); load();
    if (n.link) navigate(n.link);
  }
  async function readAll() {
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
    load();
  }

  return (
    <div className="bell">
      <button className="icon-btn" aria-label={`Notifications, ${unread} unread`} aria-expanded={open} onClick={() => setOpen(!open)}>Notifications{unread > 0 && <strong className="badge"> {unread}</strong>}</button>
      {open && (
        <div className="bell-panel" role="dialog" aria-label="Notifications">
          <div className="row" style={{ justifyContent: 'space-between', margin: 0 }}><strong>Notifications</strong>{unread > 0 && <button className="btn" onClick={readAll}>Mark all as read</button>}</div>
          {items.map((n) => (
            <button key={n.id} className="bell-item" onClick={() => openItem(n)} style={{ fontWeight: n.read_at ? 400 : 600 }}>
              {n.title}<span className="muted small" style={{ display: 'block', fontWeight: 400 }}>{n.body}</span>
            </button>
          ))}
          {items.length === 0 && <p className="muted">Nothing yet.</p>}
        </div>
      )}
    </div>
  );
}
