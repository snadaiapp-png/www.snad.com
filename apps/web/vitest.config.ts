import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  // vitest 5 / vite 8 (OXC transform) respect tsconfig "jsx": "preserve"
  // (Next.js style) and then fail to parse .tsx imports; force the automatic
  // JSX runtime here — test files never emit JSX downstream.
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    // ORDER 16D — unit tests run as the restricted sanad_app identity.
    // ORDER 16D-R (F-AUDIT-01) — the platform scope is a DB-resolved session:
    // globalSetup mints a platform session via the seeder identity and the
    // setup file declares SANAD_DB_SCOPE=session:<token>. Nothing runs as a
    // superuser, with blanket RLS bypass, or with a forgeable tenant label.
    globalSetup: ['./tests/global-setup.ts'],
    setupFiles: ['./tests/session-scope-setup.ts'],
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, '.') },
  },
});
