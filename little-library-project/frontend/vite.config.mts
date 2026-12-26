import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

/**
 * Vite host for the React frontend (the stack this project is meant to run on
 * outside the hosted preview). Run from the repository root:
 *
 *   npx vite --config frontend/vite.config.mts          dev server on :5173
 *   npx vite build --config frontend/vite.config.mts    production build → frontend/dist
 *
 * Requests to /api are proxied to the FastAPI backend (default :8000), so the
 * browser stays same-origin and uploaded cover URLs work unchanged.
 */
const frontendDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(frontendDir, '..');

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, repoRoot, '');
  const apiProxy = {
    '/api': { target: env.VITE_API_PROXY_TARGET || 'http://localhost:8000', changeOrigin: true },
  };

  return {
    root: frontendDir,
    envDir: repoRoot,
    publicDir: path.resolve(repoRoot, 'public'),
    plugins: [react()],
    // The repository's PostCSS config belongs to the Next.js host (Tailwind); the frontend is plain CSS.
    css: { postcss: { plugins: [] } },
    define: {
      // The API client reads this one expression under both hosts (see src/services/config.ts).
      'process.env.NEXT_PUBLIC_API_BASE_URL': JSON.stringify(env.VITE_API_BASE_URL || ''),
    },
    server: { port: 5173, proxy: apiProxy },
    preview: { port: 4173, proxy: apiProxy },
    build: { outDir: path.resolve(frontendDir, 'dist'), emptyOutDir: true },
  };
});
