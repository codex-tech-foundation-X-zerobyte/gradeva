import { useState } from 'react';
import { Link, NavLink, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useSchool } from '../auth/SchoolContext';
import { useModules, visibleItems } from '../lib/modules';
import { NAV, NAV_GROUPS, ROLE_LABEL, toPath, type WorkspaceKey } from '../lib/roles';
import { Logo } from '../pages/Brand';
import { renderSection } from './registry';
import { NotificationBell } from '../notices/Bell';
import { PolicyNotice } from '../legal/PolicyNotice';
import { InstallCard } from '../components/InstallCard';
import { SyncStatus } from '../components/SyncStatus';
import type { AppKey } from '../lib/tenant';

export const LEGAL = ['Terms of Service', 'Privacy Policy', 'Data protection', 'Billing and refunds', 'Cookie policy'];

const APP_LABEL: Record<AppKey, string> = { admin: 'Admin', staff: 'Staff', parent: 'Parent', student: 'Student' };

/** Base path of a workspace: /admin, /staff/<role>, /parent, /student. */
export const basePath = (app: AppKey, key: WorkspaceKey) => (app === 'staff' ? `/staff/${key}` : `/${app}`);

export function Workspace({ app, allowed }: { app: AppKey; allowed: WorkspaceKey[] }) {
  const { signOut } = useAuth();
  const { school } = useSchool();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const { off } = useModules();

  const seg = pathname.split('/').filter(Boolean);
  const wsSeg = app === 'staff' ? seg[1] : undefined;
  const section = app === 'staff' ? seg[2] : seg[1];
  const key = (wsSeg && allowed.includes(wsSeg as WorkspaceKey) ? wsSeg : allowed[0]) as WorkspaceKey;
  const base = basePath(app, key);
  const items = visibleItems(NAV[key], off);
  if (!section || (app === 'staff' && wsSeg !== key)) return <Navigate to={`${base}/${toPath(items[0])}${window.location.search}`} replace />;
  const current = items.find((i) => toPath(i) === section) ?? items[0];
  // Grouped nav: NAV_GROUPS covers every NAV item exactly once; hide items whose
  // module is off, and hide any group left empty by that filtering.
  const visible = new Set(items);
  const groups = NAV_GROUPS[key]
    .map((g) => ({ label: g.label, items: g.items.filter((i) => visible.has(i)) }))
    .filter((g) => g.items.length > 0);
  const groupedLinks = (
    <>
      {groups.map((g) => (
        <div className="nav-section" key={g.label}>
          <p className="nav-group">{g.label}</p>
          {g.items.map((i) => (
            <NavLink key={i} to={`${base}/${toPath(i)}`} onClick={() => setOpen(false)}>{i}</NavLink>
          ))}
        </div>
      ))}
    </>
  );

  return (
    <div className={app === 'admin' ? 'shell admin' : 'shell'}>
      <aside className="sidebar">
        <div className="sidebar-head">
          <div className="logo-card small"><Logo height={36} /></div>
          <p className="role">{ROLE_LABEL[key].toUpperCase()}</p>
          {allowed.length > 1 && (
            <select aria-label="Switch workspace" value={key} onChange={(e) => navigate(basePath(app, e.target.value as WorkspaceKey))}>
              {allowed.map((w) => <option key={w} value={w}>{ROLE_LABEL[w]}</option>)}
            </select>
          )}
        </div>
        <nav className="sidebar-nav" aria-label="Workspace">{groupedLinks}</nav>
        <div className="sidebar-foot">
          <nav className="sidebar-legal" aria-label="Legal">
            {LEGAL.map((l) => <Link key={l} to={`/legal/${toPath(l)}`}>{l}</Link>)}
          </nav>
          <InstallCard name={APP_LABEL[app]} />
          <button className="btn" onClick={signOut}>Log out</button>
        </div>
      </aside>
      <main className="content">
          {school?.is_demo && <div className="notice demo-banner" role="note"><strong>Demo school.</strong> You are looking at sample data. You can open everything, but nothing is saved.</div>}
          <PolicyNotice />
          <SyncStatus />
        <header className="topbar">
          <button className="icon-btn menu-btn" aria-label="Open menu" onClick={() => setOpen(true)}>Menu</button>
          <div><h1>{current}</h1><p className="muted small">{school?.name ?? 'Gradeva platform'} · {APP_LABEL[app]} app</p></div>
          <div style={{ marginLeft: 'auto' }}><NotificationBell /></div>
        </header>
        {renderSection(key, current) ?? (
          <section className="card">
            <p><strong>{current}</strong> is the next screen to build.</p>
            <p className="muted">This screen will follow the approved design.</p>
          </section>
        )}
      </main>
      <nav className="tabbar" aria-label="Main">
        {items.slice(0, 4).map((i) => <NavLink key={i} to={`${base}/${toPath(i)}`}>{i.split(' ')[0]}</NavLink>)}
        <button onClick={() => setOpen(true)}>Menu</button>
      </nav>
      {open && (
        <div className="drawer-scrim" onClick={() => setOpen(false)}>
          <aside className="drawer" role="dialog" aria-label="Menu" onClick={(e) => e.stopPropagation()}>
            <div className="logo-card small"><Logo height={36} /></div>
            <p className="role">{ROLE_LABEL[key].toUpperCase()}</p>
            <nav>{groupedLinks}</nav>
            <p className="role">LEGAL</p>
            <nav>{LEGAL.map((l) => <Link key={l} to={`/legal/${toPath(l)}`} onClick={() => setOpen(false)}>{l}</Link>)}</nav>
            <InstallCard name={APP_LABEL[app]} />
            <button className="btn" onClick={signOut}>Log out</button>
          </aside>
        </div>
      )}
    </div>
  );
}
