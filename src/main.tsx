import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { AuthProvider } from './auth/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SchoolProvider } from './auth/SchoolContext';
import '@fontsource-variable/public-sans';
import '@fontsource-variable/bricolage-grotesque';
import './lib/theme';
import './lib/pwa';
import './styles/index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
    <BrowserRouter>
      <SchoolProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </SchoolProvider>
    </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
);
