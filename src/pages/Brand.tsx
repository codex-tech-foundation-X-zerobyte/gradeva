import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useSchool } from '../auth/SchoolContext';
import { initials } from '../lib/brand';
import { ThemeToggle } from '../components/ThemeToggle';

/** Gradeva's own mark and name. The wordmark is live text so it stays readable in dark mode. */
export function Wordmark({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="wordmark" aria-label="Gradeva">
      <img src="/mark.png" alt="" width={30} height={34} />
      <span>Grade<b>va</b></span>
    </Link>
  );
}

/** A school's identity as a square: its logo if it has one, otherwise its initials on its brand colour. */
export function SchoolTile({ name, logo }: { name: string; logo?: string | null }) {
  return logo ? <span className="school-tile"><img src={logo} alt="" /></span> : <span className="school-tile" aria-hidden="true">{initials(name)}</span>;
}

/** Kept for any caller that wants the plain logo: the school's logo or name, or Gradeva's. */
export function Logo({ height = 48 }: { height?: number }) {
  const { school } = useSchool();
  if (school?.logo_url) return <img src={school.logo_url} alt={school.name} style={{ height }} />;
  if (school) return <strong className="school-name">{school.name}</strong>;
  return <img src="/logo.png" alt="Gradeva School Management System" style={{ height }} />;
}

export function AuthShell({ title, subtitle, children, dark = false }: { title: string; subtitle: string; children: ReactNode; dark?: boolean }) {
  const { school } = useSchool();
  return (
    <div className={dark ? 'auth dark' : 'auth'}>
      <aside className="auth-side">
        {school ? (
          <div className="auth-brand"><SchoolTile name={school.name} logo={school.logo_url} /><span>{school.name}</span></div>
        ) : <Wordmark />}
        <div>
          <h2>{school ? `Welcome to ${school.name}` : 'School management made simple.'}</h2>
          <p>Fees, results, attendance and parents in one place.</p>
        </div>
        <p className="small muted" style={{ margin: 0 }}>{school ? 'Powered by Gradeva' : 'Built for small private schools in Nigeria'}</p>
      </aside>
      <main className="auth-main">
        <div className="corner"><ThemeToggle /></div>
        <div className="auth-card">
          <h1>{title}</h1>
          <p className="muted">{subtitle}</p>
          {children}
        </div>
      </main>
    </div>
  );
}
