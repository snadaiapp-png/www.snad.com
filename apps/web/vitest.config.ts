import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    // ORDER 16D — unit tests run as the restricted sanad_app identity and must
    // declare their DB scope explicitly (platform = '*' GUC context); nothing
    // runs as a superuser or with blanket RLS bypass.
    env: {
      // '*' is the literal platform-scope GUC value the 16D RLS policies expect
      SANAD_DB_SCOPE: '*',
    },
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, '.') },
  },
});
