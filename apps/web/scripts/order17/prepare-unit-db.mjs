#!/usr/bin/env node
/**
 * ORDER 17-R §6 — prepare-unit-db.mjs (re-created as a re-runnable source
 * artifact; the original was lost with the sandbox recycle and was never
 * committed).
 *
 * Idempotently prepares a disposable UNIT-test database so every run starts
 * from a byte-clean state:
 *   1. recreate the database (DROP + CREATE — the run is authoritative);
 *   2. D5 Test-Administration provisioning (gate roles + one-time migration
 *      membership + temporary schema-CREATE), identical to the CI gate;
 *   3. `prisma migrate deploy` (all 10 migrations, fail-closed guards on);
 *   4. migration privilege closure + independent verification (revocation →
 *      catalog assertions → runtime probes → NumberMigrationGate CLOSED);
 *   5. seed via the RESTRICTED seeder identity (sanad_seeder — never admin).
 *
 * Environment (defaults match the certified local battery):
 *   SANAD_TEST_PGHOST (127.0.0.1)  SANAD_TEST_PGPORT (55432)  SANAD_TEST_PGUSER (postgres)
 *   UNIT_DB (default sanad_unit)
 *
 * Prints a machine-readable JSON summary and the exact environment exports a
 * unit run needs (APP_DATABASE_URL / SANAD_SEED_DATABASE_URL / …). Nothing
 * here ever touches a cloud database.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { recreateDatabase, provisionRoles, migrateDeploy, migrationClosure, adminUrl, appUrl, PGHOST, PGPORT, WEB_DIR } from './tests/harness-core.mjs';

const DB = (() => {
  const i = process.argv.indexOf('--db');
  const v = i >= 0 ? process.argv[i + 1] : undefined;
  if (v && !/^[a-z0-9_]+$/.test(v)) throw new Error('bad --db name');
  return v ?? 'sanad_unit';
})();

const seedUrl = `postgresql://sanad_seeder:sanad-ci-synthetic-seeder@${PGHOST}:${PGPORT}/${DB}`;

console.log(`[prepare-unit-db] 1/5 recreate ${DB}`);
await recreateDatabase(DB);

console.log('[prepare-unit-db] 2/5 D5 provisioning (roles verified)');
await provisionRoles(DB);

console.log('[prepare-unit-db] 3/5 prisma migrate deploy (10 migrations)');
const mig = migrateDeploy(DB);
if (!mig.ok) {
  console.error('[prepare-unit-db] FAILED: migrate deploy\n' + mig.stdout.slice(-1500) + mig.stderr.slice(-800));
  process.exit(1);
}

console.log('[prepare-unit-db] 4/5 privilege closure + verification');
const closure = await migrationClosure(DB); // throws on the first violation

console.log('[prepare-unit-db] 5/5 seed via restricted sanad_seeder');
const seed = spawnSync('node', ['prisma/seed.mjs'], {
  cwd: WEB_DIR, encoding: 'utf8', timeout: 600000,
  env: { ...process.env, SANAD_SEED_DATABASE_URL: seedUrl, SANAD_BACKFILL_DATABASE_URL: adminUrl(DB), SANAD_SEED_DEMO: '1', PAYMENTS_MODE: 'OFF' },
});
if (seed.status !== 0) {
  console.error('[prepare-unit-db] FAILED: seed\n' + (seed.stdout || '').slice(-1500) + (seed.stderr || '').slice(-800));
  process.exit(1);
}

const summary = {
  db: DB,
  host: PGHOST,
  port: PGPORT,
  migrations: closure.migrations,
  migrationGateStatus: closure.migrationGateStatus,
  sealed: true,
  env: {
    APP_DATABASE_URL: appUrl(DB),
    DATABASE_URL: appUrl(DB),
    DIRECT_URL: appUrl(DB),
    SANAD_SEED_DATABASE_URL: seedUrl,
    PAYMENTS_MODE: 'OFF',
  },
};
console.log('[prepare-unit-db] READY');
console.log(JSON.stringify(summary, null, 2));
