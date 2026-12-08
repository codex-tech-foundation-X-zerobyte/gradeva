import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { AuthProvider } from './auth/AuthContext';
import { SchoolProvider } from './auth/SchoolContext';
import '@fontsource-variable/inter';
import '@fontsource-variable/sora';
import './lib/theme';
import './lib/pwa';
import './styles.css';
import './theme.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <SchoolProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </SchoolProvider>
    </BrowserRouter>
  </StrictMode>,
);
