import { lazy, Suspense, useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import { useSchool } from './auth/SchoolContext';
import { isConfigured } from './lib/supabase';
import { LoadingScreen, NotFound, SetupNotice } from './pages/Misc';

const FindSchool = lazy(() => import('./pages/FindSchool').then((m) => ({ default: m.FindSchool })));
const Landing = lazy(() => import('./pages/Landing').then((m) => ({ default: m.Landing })));
const LegalPage = lazy(() => import('./legal/LegalPage').then((m) => ({ default: m.LegalPage })));
const RegisterPage = lazy(() => import('./pages/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const ApplyPage = lazy(() => import('./admissions/ApplyPage').then((m) => ({ default: m.ApplyPage })));
const ExamSignIn = lazy(() => import('./entrance/ExamSignIn').then((m) => ({ default: m.ExamSignIn })));
const SchoolHome = lazy(() => import('./pages/SchoolHome').then((m) => ({ default: m.SchoolHome })));
const AppRoot = lazy(() => import('./workspace/AppRoot').then((m) => ({ default: m.AppRoot })));
const FeaturesPage = lazy(() => import('./pages/PublicPages').then((m) => ({ default: m.FeaturesPage })));
const PricingPage = lazy(() => import('./pages/PublicPages').then((m) => ({ default: m.PricingPage })));
const AboutPage = lazy(() => import('./pages/PublicPages').then((m) => ({ default: m.AboutPage })));
const DexCallbackPage = lazy(() => import('./components/DexSignIn').then((m) => ({ default: m.DexCallbackPage })));
const SupportPage = lazy(() => import('./pages/PublicPages').then((m) => ({ default: m.SupportPage })));


export function App() {
  const { pathname, hash } = useLocation();
  useEffect(() => { if (!hash) window.scrollTo(0, 0); if (/^\/(admin|staff|parent|student)(\/|$)/.test(pathname)) document.title = 'Gradeva'; }, [pathname, hash]); // a new page starts at its heading, not where the last page was scrolled to
  const { slug, loading, notFound, unreachable } = useSchool();
  const { loading: authLoading } = useAuth();

  if (!isConfigured) return <SetupNotice />;
  if (loading || authLoading) return <LoadingScreen />;
  if (slug && notFound) return <NotFound message="We could not find that school. Please check the link." />;
  if (slug && unreachable) return <NotFound message="You are offline, and this phone has not opened this school before. Connect once and it will open without a signal after that." />;

  return (
    <Suspense fallback={<LoadingScreen />}>
    <Routes>
      <Route path="/" element={slug ? <SchoolHome /> : <Landing />} />
      <Route path="/features" element={slug ? <SchoolHome /> : <FeaturesPage />} />
      <Route path="/pricing" element={slug ? <SchoolHome /> : <PricingPage />} />
      <Route path="/about" element={slug ? <SchoolHome /> : <AboutPage />} />
      <Route path="/support" element={slug ? <SchoolHome /> : <SupportPage />} />
      <Route path="/find" element={slug ? <SchoolHome /> : <FindSchool />} />
      <Route path="/apply" element={slug ? <ApplyPage /> : <NotFound message="Page not found." />} />
      <Route path="/exam" element={slug ? <ExamSignIn /> : <NotFound message="Page not found." />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/auth/callback" element={<DexCallbackPage />} />
      <Route path="/legal/:doc" element={<LegalPage />} />
      <Route path="/admin/*" element={<AppRoot app="admin" />} />
      <Route path="/staff/*" element={<AppRoot app="staff" />} />
      <Route path="/parent/*" element={<AppRoot app="parent" />} />
      <Route path="/student/*" element={<AppRoot app="student" />} />
      <Route path="*" element={<NotFound message="Page not found." />} />
    </Routes>
    </Suspense>
  );
}
