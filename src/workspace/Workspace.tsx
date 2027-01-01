import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, CornerDownLeft, FileText, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search, X } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useStackTables } from '../components/stackTables';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from '../lib/supabase';
import { useModules, visibleItems } from '../lib/modules';
import { NAV, ROLE_LABEL, toPath, type WorkspaceKey } from '../lib/roles';
import { initials } from '../lib/brand';
import { SchoolTile } from '../pages/Brand';
import { renderSection, warmOfflineScreens } from './registry';
import { groupNav, groupOf, iconFor } from './navMeta';
import { NotificationBell } from '../notices/Bell';
import { PolicyNotice } from '../legal/PolicyNotice';
import { InstallCard } from '../components/InstallCard';
import { SyncStatus } from '../components/SyncStatus';
import { ThemeToggle } from '../components/ThemeToggle';
import { useDismiss } from '../components/useDismiss';
import type { AppKey } from '../lib/tenant';

export const LEGAL = ['Terms of Service', 'Privacy Policy', 'Data protection', 'Billing and refunds', 'Cookie policy'];

const APP_LABEL: Record<AppKey, string> = { admin: 'Admin', staff: 'Staff', parent: 'Parent', student: 'Student' };
const RAIL_KEY = 'gradeva-rail';

/** Base path of a workspace: /admin, /staff/<role>, /parent, /student. */
export const basePath = (app: AppKey, key: WorkspaceKey) => (app === 'staff' ? `/staff/${key}` : `/${app}`);

const readCollapsed = () => { try { return localStorage.getItem(RAIL_KEY) === 'collapsed'; } catch { return false; } };

/** The menu itself. Used in the desktop sidebar and in the phone drawer. Collapsed means icons only, with a tooltip. */
function NavList({ role, items, base, collapsed, onGo }: { role: WorkspaceKey; items: string[]; base: string; collapsed: boolean; onGo?: () => void }) {
  const groups = groupNav(role, items);
  return (
    <nav aria-label="Workspace">
      {groups.map((g, gi) => (
        <div className="nav-group" key={g.label ?? gi} role="group" aria-label={g.label ?? undefined}>
          {g.label && <span className="nav-label" aria-hidden="true">{g.label}</span>}
          {g.items.map((i) => {
            const Icon = iconFor(i);
            return (
              <NavLink key={i} to={`${base}/${toPath(i)}`} onClick={onGo} className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')} data-tip={collapsed ? i : undefined} title={collapsed ? i : undefined}>
                <Icon aria-hidden="true" /><span className="nav-text">{i}</span>
              </NavLink>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function UserMenu({ app, allowed, role, onSwitch }: { app: AppKey; allowed: WorkspaceKey[]; role: WorkspaceKey; onSwitch: (w: WorkspaceKey) => void }) {
  const { session, signOut } = useAuth();
  const { school } = useSchool();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const email = session?.user.email ?? '';
  const who = (session?.user.user_metadata?.full_name as string | undefined) ?? email.split('@')[0] ?? ROLE_LABEL[role];
  return (
    <div className="pop-wrap" ref={ref}>
      <button className="user-btn" aria-haspopup="menu" aria-expanded={open} aria-label="Account menu" onClick={() => setOpen(!open)}>
        <span className="avatar" aria-hidden="true">{initials(who)}</span><ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-head"><strong>{who}</strong><span>{ROLE_LABEL[role]}{school ? ` · ${school.name}` : ''}</span></div>
          {allowed.length > 1 && (
            <>
              <span className="menu-label">Switch workspace</span>
              <select aria-label="Switch workspace" value={role} onChange={(e) => { onSwitch(e.target.value as WorkspaceKey); close(); }}>
                {allowed.map((w) => <option key={w} value={w}>{ROLE_LABEL[w]}</option>)}
              </select>
            </>
          )}
          <span className="menu-label">Legal</span>
          {LEGAL.map((l) => <Link key={l} role="menuitem" to={`/legal/${toPath(l)}`} onClick={close}><FileText aria-hidden="true" />{l}</Link>)}
          <hr />
          <InstallCard name={APP_LABEL[app]} />
          <button role="menuitem" className="danger" onClick={signOut}><LogOut aria-hidden="true" />Log out</button>
        </div>
      )}
    </div>
  );
}

/** Ctrl or Cmd + K: type a few letters and jump to any screen in this workspace. */
function JumpPalette({ items, base, role, onClose }: { items: string[]; base: string; role: WorkspaceKey; onClose: () => void }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const found = useMemo(() => {
    const t = q.trim().toLowerCase();
    return items.filter((i) => !t || i.toLowerCase().includes(t) || (groupOf(role, i) ?? '').toLowerCase().includes(t));
  }, [items, q, role]);
  const go = (i: string) => { navigate(`${base}/${toPath(i)}${window.location.search}`); onClose(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(a + 1, found.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && found[at]) go(found[at]);
    else if (e.key === 'Escape') onClose();
  };
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="jump" role="dialog" aria-label="Find a page" onMouseDown={(e) => e.stopPropagation()}>
        <div className="jump-input">
          <Search aria-hidden="true" />
          <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={onKey} placeholder="Find a page, for example debtors or attendance" aria-label="Search pages" />
          <kbd>Esc</kbd>
        </div>
        {found.length === 0 ? <p className="jump-empty">No page matches that.</p> : (
          <ul role="listbox" aria-label="Pages">
            {found.map((i, n) => {
              const Icon = iconFor(i);
              return (
                <li key={i} role="option" aria-selected={n === at}>
                  <button type="button" onClick={() => go(i)} onMouseEnter={() => setAt(n)}>
                    <Icon aria-hidden="true" />{i}<small>{groupOf(role, i) ?? ''}{n === at && <CornerDownLeft size={13} aria-hidden="true" />}</small>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export function Workspace({ app, allowed }: { app: AppKey; allowed: WorkspaceKey[] }) {
  const { school } = useSchool();
  const navigate = useNavigate();
  const pageRef = useRef<HTMLElement>(null);
  useStackTables(pageRef); // list tables read as cards on a phone
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [jump, setJump] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const { off } = useModules();
  const [setupDone, setSetupDone] = useState<boolean | null>(null);
  // Real completion state from the school row (setup_completed_at, set by complete_setup). No dismiss:
  // the alert shows while setup is unfinished and is gone for good once it is finished.
  useEffect(() => {
    if (!school || school.is_demo) { setSetupDone(true); return; }
    let live = true;
    supabase.from('schools').select('setup_completed_at').eq('id', school.id).single()
      .then(({ data }) => { if (live) setSetupDone(Boolean((data as { setup_completed_at: string | null } | null)?.setup_completed_at)); });
    return () => { live = false; };
  }, [school, pathname]);

  useEffect(() => { try { localStorage.setItem(RAIL_KEY, collapsed ? 'collapsed' : 'open'); } catch { /* storage blocked: it just will not be remembered */ } }, [collapsed]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setJump((j) => !j); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  useEffect(() => { setOpen(false); }, [pathname]);
  const roleKey = pathname.split('/')[1] === 'staff' ? pathname.split('/')[2] : undefined;
  useEffect(() => {
    if (roleKey !== 'teacher') return;
    const t = window.setTimeout(() => warmOfflineScreens('teacher'), 1500); // after the first screen has settled
    return () => window.clearTimeout(t);
  }, [roleKey]);
  // In a long menu, keep the current screen in view without moving the page itself.
  useEffect(() => {
    const t = requestAnimationFrame(() => {
      const rail = document.querySelector('.rail-scroll'); const link = rail?.querySelector('.nav-link.active') as HTMLElement | null;
      if (rail && link) { const r = rail.getBoundingClientRect(); const l = link.getBoundingClientRect(); if (l.top < r.top || l.bottom > r.bottom) rail.scrollTop += l.top - r.top - r.height / 3; else if (rail.scrollTop > 0 && l.top - r.top < r.height) rail.scrollTop = Math.max(0, rail.scrollTop); }
    });
    return () => cancelAnimationFrame(t);
  }, [pathname]);

  const seg = pathname.split('/').filter(Boolean);
  const wsSeg = app === 'staff' ? seg[1] : undefined;
  const section = app === 'staff' ? seg[2] : seg[1];
  const key = (wsSeg && allowed.includes(wsSeg as WorkspaceKey) ? wsSeg : allowed[0]) as WorkspaceKey;
  const base = basePath(app, key);
  const items = visibleItems(NAV[key], off);
  if (section === 'login') return <Navigate to={`${base}/${toPath(items[0])}${window.location.search}`} replace />;
  if (section === 'setup') { const q = new URLSearchParams(window.location.search); q.set('tab', 'setup'); return <Navigate to={`${base}/school-settings?${q.toString()}`} replace />; }
  const current = items.find((i) => toPath(i) === section);
  if (!section || !current || (app === 'staff' && wsSeg !== key)) return <Navigate to={`${base}/${toPath(items[0])}${window.location.search}`} replace />;
  const crumb = groupOf(key, current);
  const schoolName = school?.name ?? 'Gradeva';

  const identity = (
    <>
      {school ? <SchoolTile name={school.name} logo={school.logo_url} /> : <span className="school-tile mark"><img src="/mark.png" alt="" /></span>}
      <div className="rail-id"><strong>{schoolName}</strong><span>{ROLE_LABEL[key]}</span></div>
    </>
  );

  return (
    <div className="app" data-collapsed={collapsed}>
      <aside className="rail" aria-label="Sidebar">
        <div className="rail-head">{identity}</div>
        {school && <div className="rail-brand" aria-label="Gradeva"><img src="/mark.png" alt="" /><span>Grade<b>va</b></span></div>}
        <div className="rail-scroll"><NavList role={key} items={items} base={base} collapsed={collapsed} /></div>
        <div className="rail-foot">
          <button type="button" className="rail-btn" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} data-tip={collapsed ? 'Expand sidebar' : undefined}>
            {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}<span className="nav-text">Collapse sidebar</span>
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar no-print">
          <button className="icon-btn menu-btn" aria-label="Open menu" onClick={() => setOpen(true)}><Menu aria-hidden="true" /></button>
          <div className="topbar-where"><strong>{schoolName}</strong><span className="hide-sm">· {ROLE_LABEL[key]}</span></div>
          <div className="topbar-spacer" />
          <button type="button" className="jump-btn" onClick={() => setJump(true)} aria-label="Find a page"><Search aria-hidden="true" /><span>Find a page</span><kbd>Ctrl K</kbd></button>
          <NotificationBell />
          <ThemeToggle />
          <UserMenu app={app} allowed={allowed} role={key} onSwitch={(w) => navigate(basePath(app, w))} />
        </header>

        <main className="page" ref={pageRef}>
          {school?.is_demo && <div className="notice demo-banner" role="note"><strong>Demo school.</strong> You are looking at sample data. You can open everything, but nothing is saved.</div>}
          {key === 'owner' && setupDone === false && current !== 'School settings' && (
            <div className="setup-alert" role="alert">
              <div><strong>You have not finished setting up your school.</strong><span>Complete setup so fees, classes and parents work properly.</span></div>
              <Link className="btn primary" to={`${base}/school-settings?tab=setup`}>Complete setup</Link>
            </div>
          )}
          <PolicyNotice />
          <SyncStatus />
          <div className="page-head">
            <div>
              {crumb && <p className="crumb">{crumb}</p>}
              <h1>{current}</h1>
            </div>
          </div>
          <Suspense fallback={<p className="center" role="status">Loading...</p>}>{renderSection(key, current) ?? (
            <section className="card">
              <p><strong>{current}</strong> is the next screen to build.</p>
              <p className="muted">This screen will follow the approved design.</p>
            </section>
          )}</Suspense>
        </main>
      </div>

      <nav className="tabbar no-print" aria-label="Main">
        {items.slice(0, 4).map((i) => {
          const Icon = iconFor(i);
          return <NavLink key={i} to={`${base}/${toPath(i)}`} className={({ isActive }) => (isActive ? 'active' : undefined)}><Icon aria-hidden="true" />{i.split(' ')[0]}</NavLink>;
        })}
        <button onClick={() => setOpen(true)}><Menu aria-hidden="true" />Menu</button>
      </nav>

      {open && (
        <div className="drawer-scrim" onClick={() => setOpen(false)}>
          <aside className="drawer" role="dialog" aria-label="Menu" onClick={(e) => e.stopPropagation()}>
            <div className="rail-head">{identity}<button className="icon-btn" aria-label="Close menu" onClick={() => setOpen(false)}><X aria-hidden="true" /></button></div>
            {school && <div className="rail-brand" aria-label="Gradeva"><img src="/mark.png" alt="" /><span>Grade<b>va</b></span></div>}
            <div className="rail-scroll"><NavList role={key} items={items} base={base} collapsed={false} onGo={() => setOpen(false)} /></div>
          </aside>
        </div>
      )}
      {jump && <JumpPalette items={items} base={base} role={key} onClose={() => setJump(false)} />}
    </div>
  );
}
