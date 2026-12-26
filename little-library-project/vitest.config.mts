import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

const root = path.dirname(fileURLToPath(import.meta.url));

/**
 * One runner for every TypeScript test:
 * - frontend/src/**            UI and feature tests (jsdom, chosen per file)
 * - tests/api/**               the Next.js API against the real PostgreSQL database
 * - tests/integration/**       the UI talking to the real API and database
 *
 *   npx vitest run
 */
export default defineConfig({
  plugins: [react()],
  css: { postcss: { plugins: [] } },
  resolve: {
    alias: {
      '@frontend': path.resolve(root, 'frontend/src'),
      '@': path.resolve(root, 'src'),
    },
  },
  test: {
    environment: 'node',
    include: ['frontend/src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
    // DATABASE_URL and friends come from .env, exactly as they do for the app.
    env: loadEnv('test', root, ''),
    // The database-backed suites share one PostgreSQL database.
    fileParallelism: false,
    testTimeout: 15000,
  },
});
