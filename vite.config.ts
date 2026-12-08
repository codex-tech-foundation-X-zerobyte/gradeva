import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { APPS, buildManifest, schoolFor, type App } from './shared/manifest';

/** Serves /api/manifest while developing, the same way the Vercel function does when deployed. */
function manifestDev(env: Record<string, string>): Plugin {
  return {
    name: 'gradeva-manifest-dev',
    configureServer(server) {
      server.middlewares.use('/api/manifest', async (req, res) => {
        const url = new URL(req.url ?? '', 'http://localhost');
        const app = url.searchParams.get('app') as App;
        if (!APPS.includes(app)) { res.statusCode = 400; res.end('Unknown app'); return; }
        const school = app === 'admin' ? null : await schoolFor(url.searchParams.get('school'), env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY);
        res.setHeader('Content-Type', 'application/manifest+json');
        res.end(JSON.stringify(buildManifest(app, school)));
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), manifestDev(loadEnv(mode, process.cwd(), 'VITE_'))],
  test: { environment: 'node', include: ['src/**/*.test.{ts,tsx}'] },
}));
