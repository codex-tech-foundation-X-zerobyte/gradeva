import { Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import { useSchool } from './auth/SchoolContext';
import { isConfigured } from './lib/supabase';
import { FindSchool } from './pages/FindSchool';
import { Landing } from './pages/Landing';
import { NotFound, SetupNotice } from './pages/Misc';
import { LegalPage } from './legal/LegalPage';
import { RegisterPage } from './pages/RegisterPage';
import { ApplyPage } from './admissions/ApplyPage';
import { SchoolHome } from './pages/SchoolHome';
import { ThemeToggle } from './components/ThemeToggle';
import { AppRoot } from './workspace/AppRoot';

export function App() {
  const { slug, loading, notFound } = useSchool();
  const { loading: authLoading } = useAuth();

  if (!isConfigured) return <SetupNotice />;
  if (loading || authLoading) return <p className="center">Loading...</p>;
  if (slug && notFound) return <NotFound message="We could not find that school. Please check the link." />;

  return (
    <>
    <ThemeToggle />
    <Routes>
      <Route path="/" element={slug ? <SchoolHome /> : <Landing />} />
      <Route path="/find" element={slug ? <SchoolHome /> : <FindSchool />} />
      <Route path="/apply" element={slug ? <ApplyPage /> : <NotFound message="Page not found." />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/legal/:doc" element={<LegalPage />} />
      <Route path="/admin/*" element={<AppRoot app="admin" />} />
      <Route path="/staff/*" element={<AppRoot app="staff" />} />
      <Route path="/parent/*" element={<AppRoot app="parent" />} />
      <Route path="/student/*" element={<AppRoot app="student" />} />
      <Route path="*" element={<NotFound message="Page not found." />} />
    </Routes>
    </>
  );
}
