/**
 * ORDER 16D-R — declare the minted session credential as the static DB scope
 * for every test worker (read before lib/db.ts is imported by any test).
 */
import { readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const f = join(tmpdir(), 'sanad-vitest-scope.json');
if (existsSync(f)) {
  const { token } = JSON.parse(readFileSync(f, 'utf-8')) as { token: string };
  process.env.SANAD_DB_SCOPE = `session:${token}`;
} else if (!process.env.SANAD_DB_SCOPE?.startsWith('session:')) {
  throw new Error('No minted test session found — globalSetup must run first (ORDER 16D-R fail-closed)');
}
