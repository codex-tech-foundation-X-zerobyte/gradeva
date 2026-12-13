import { useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { COMING_SOON, MODULES, MODULES_CHANGED, offFrom, type ModuleKey } from '../lib/modules';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';

export function ModulesPage() {
  const { school } = useSchool();
  const [on, setOn] = useState<Record<ModuleKey, boolean> | null>(null);
  const [saved, setSaved] = useState<Record<ModuleKey, boolean> | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!school) return;
    supabase.from('school_modules').select('module,enabled').eq('school_id', school.id).then(({ data }) => {
      const off = offFrom((data ?? []) as { module: string; enabled: boolean }[]);
      const state = Object.fromEntries(MODULES.map((m) => [m.key, !off.includes(m.key)])) as Record<ModuleKey, boolean>;
      setOn(state); setSaved(state);
    });
  }, [school]);

  if (!on || !saved || !school) return <p>Loading...</p>;
  const changed = MODULES.filter((m) => on[m.key] !== saved[m.key]);

  async function save() {
    setBusy(true); setError(null); setMsg(null);
    const { error: e } = await supabase.from('school_modules').upsert(changed.map((m) => ({ school_id: school!.id, module: m.key, enabled: on![m.key] })), { onConflict: 'school_id,module' });
    setBusy(false);
    if (e) { setError('Could not save. Try again.'); return; }
    setSaved({ ...on! }); setMsg('Saved. The menus have been updated.');
    window.dispatchEvent(new Event(MODULES_CHANGED));
  }

  return (
    <div>
      <section className="card">
        <p className="muted">Turn on only what your school uses. Turning one off hides it from the menus. Nothing is deleted, and you can turn it back on any time.</p>
        {MODULES.map((m) => (
          <div key={m.key} className="item" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 10 }}>
            <div><strong>{m.label}</strong><p className="muted small">{m.note}</p></div>
            <label className="check" style={{ margin: 0 }}>
              <input type="checkbox" checked={on[m.key]} onChange={(e) => setOn({ ...on, [m.key]: e.target.checked })} aria-label={m.label} />{on[m.key] ? 'On' : 'Off'}
            </label>
          </div>
        ))}
        {COMING_SOON.map((m) => (
          <div key={m.label} className="item" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 10, opacity: 0.7 }}>
            <div><strong>{m.label}</strong><p className="muted small">{m.note}</p></div>
            <span className="muted small">Coming soon</span>
          </div>
        ))}
      </section>
      <Err msg={error} />
      {msg && <p role="status">{msg}</p>}
      <p><button className="btn primary" onClick={save} disabled={busy || changed.length === 0}>{busy ? 'Saving...' : 'Save changes'}</button></p>
    </div>
  );
}
