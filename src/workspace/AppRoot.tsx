import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useSchool } from '../auth/SchoolContext';
import { ROOT_DOMAIN } from '../lib/supabase';
import { useAppManifest } from '../lib/pwa';
import { SCHOOL_APPS, schoolUrl, type AppKey } from '../lib/tenant';
import type { WorkspaceKey } from '../lib/roles';
import { LoginPage } from '../pages/LoginPage';
import { LoadingScreen, NotFound } from '../pages/Misc';
import { Workspace } from './Workspace';

export const APP_WORKSPACES: Record<AppKey, WorkspaceKey[]> = {
  admin: ['super'],
  staff: ['owner', 'principal', 'bursar', 'registrar', 'teacher'],
  parent: ['parent'],
  student: ['student'],
};
const APP_NAME: Record<AppKey, string> = { admin: 'Admin', staff: 'Staff', parent: 'Parent', student: 'Student' };

/** One installable app. Signed out shows its own login; signed in checks the person belongs here, then shows the workspace. */
export function AppRoot({ app }: { app: AppKey }) {
  const { slug } = useSchool();
  const { session, ready, workspaces, signOut } = useAuth();
  useAppManifest(app, slug);

  if (app === 'admin' && slug) return <NotFound message="Page not found." />;
  if (app !== 'admin' && !slug) {
    return <div className="center not-found"><img src="/mark.png" alt="" width={52} height={59} /><h1>Open your school's link</h1>
      <p>The {APP_NAME[app].toLowerCase()} app lives at your school's own address. Ask your school for the link, or find it on the home page.</p>
      <Link className="btn primary" to="/">Find my school</Link></div>;
  }
  if (!session) return <LoginPage kind={app === 'admin' ? 'super' : app} />;
  if (!ready) return <LoadingScreen />;

  const allowed = APP_WORKSPACES[app].filter((w) => workspaces.includes(w));
  if (allowed.length === 0) {
    const other = SCHOOL_APPS.find((a) => a !== app && APP_WORKSPACES[a].some((w) => workspaces.includes(w)));
    const href = other && slug ? schoolUrl(slug, other, ROOT_DOMAIN, window.location) : null;
    return (
      <div className="center not-found">
        <img src="/mark.png" alt="" width={52} height={59} />
        <h1>This is not your app</h1>
        <p>Your account does not have access to the {APP_NAME[app].toLowerCase()} app.</p>
        {href && <a className="btn primary" href={href}>Open the {APP_NAME[other!].toLowerCase()} app</a>}
        <button className="btn" onClick={signOut}>Log out</button>
        <p><Link to="/">Back to home</Link></p>
      </div>
    );
  }
  return <Workspace app={app} allowed={allowed} />;
}
