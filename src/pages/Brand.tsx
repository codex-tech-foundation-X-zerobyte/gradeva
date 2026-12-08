import type { ReactNode } from 'react';
import { useSchool } from '../auth/SchoolContext';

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
        <div className="logo-card"><Logo /></div>
        <h2>{school ? `Welcome to ${school.name}` : 'School management made simple.'}</h2>
        <p>Fees, results, attendance and parents in one place.</p>
      </aside>
      <main className="auth-main">
        <div className="auth-card">
          <h1>{title}</h1>
          <p className="muted">{subtitle}</p>
          {children}
        </div>
      </main>
    </div>
  );
}
