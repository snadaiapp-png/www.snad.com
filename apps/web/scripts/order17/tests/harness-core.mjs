#!/usr/bin/env node
/**
 * ORDER 17 — harness core: isolated local PostgreSQL lifecycle helpers.
 * Every database created here is disposable, local (127.0.0.1:55432), and
 * rebuilt from scratch per run. Nothing here ever touches a cloud database.
 */
import { Client } from 'pg';
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PGHOST = process.env.SANAD_TEST_PGHOST ?? '127.0.0.1';
export const PGPORT = Number(process.env.SANAD_TEST_PGPORT ?? 55432);
export const PGUSER = process.env.SANAD_TEST_PGUSER ?? 'postgres';
// ORDER 17-R §3/§6: the defaults match the certified local battery (55432);
// CI overrides SANAD_TEST_PGPORT to reach its dedicated harness PostgreSQL 17
// service container, keeping the unit/E2E environment (5432) fully separated.
export const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export function adminUrl(db) {
  return `postgresql://${PGUSER}@${PGHOST}:${PGPORT}/${db}`;
}
export function appUrl(db) {
  return `postgresql://sanad_app:sanad-ci-synthetic-app@${PGHOST}:${PGPORT}/${db}`;
}

export async function adminClient(db) {
  const c = new Client({ host: PGHOST, port: PGPORT, user: PGUSER, database: db });
  await c.connect();
  return c;
}
export async function appClient(db) {
  const c = new Client({ connectionString: appUrl(db) });
  await c.connect();
  return c;
}

/** Creates (recreating first) a disposable database. */
export async function recreateDatabase(db) {
  const c = await adminClient('postgres');
  try {
    await c.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE datname = $1 AND pid <> pg_backend_pid()`, [db]);
    await c.query(`DROP DATABASE IF EXISTS ${q(db)}`);
    await c.query(`CREATE DATABASE ${q(db)}`);
  } finally { await c.end(); }
}

function q(ident) { return '"' + ident.replace(/"/g, '""') + '"'; }

/**
 * D5 provisioning (Test-Administration model, identical to the CI gate):
 * the gate roles + migration identity + one-time membership WITH ADMIN OPTION
 * + temporary schema-CREATE. Idempotent per cluster (roles are cluster-wide).
 */
export async function provisionRoles(db) {
  const c = await adminClient(db);
  const steps = [];
  try {
    await c.query(`
      DO $p$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sanad_ledger_owner') THEN
          CREATE ROLE sanad_ledger_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sanad_app') THEN
          CREATE ROLE sanad_app LOGIN PASSWORD 'sanad-ci-synthetic-app' NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOBYPASSRLS;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sanad_backup') THEN
          CREATE ROLE sanad_backup NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sanad_auditor') THEN
          CREATE ROLE sanad_auditor NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sanad_migrator') THEN
          CREATE ROLE sanad_migrator LOGIN PASSWORD 'sanad-ci-synthetic-migrator' NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOBYPASSRLS;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sanad_seeder') THEN
          CREATE ROLE sanad_seeder LOGIN PASSWORD 'sanad-ci-synthetic-seeder' NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOBYPASSRLS;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sanad_authenticator') THEN
          CREATE ROLE sanad_authenticator LOGIN PASSWORD 'sanad-ci-synthetic-authenticator' NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOBYPASSRLS;
        END IF;
        IF NOT pg_has_role('sanad_migrator', 'sanad_ledger_owner', 'member') THEN
          GRANT sanad_ledger_owner TO sanad_migrator WITH ADMIN OPTION;
        END IF;
        IF NOT has_schema_privilege('sanad_migrator', 'public', 'CREATE') THEN
          GRANT CREATE ON SCHEMA public TO sanad_migrator;
        END IF;
      END $p$;`);
    steps.push('roles-provisioned');
    // fail-closed verification (N2/N3)
    await c.query(`
      DO $v$ BEGIN
        IF NOT pg_has_role('sanad_migrator', 'sanad_ledger_owner', 'member') THEN
          RAISE EXCEPTION 'VERIFY-FAILED: membership missing';
        END IF;
        IF NOT has_schema_privilege('sanad_migrator', 'public', 'CREATE') THEN
          RAISE EXCEPTION 'VERIFY-FAILED: temporary CREATE missing';
        END IF;
      END $v$;`);
    steps.push('roles-verified');
  } finally { await c.end(); }
  return steps;
}

/** prisma migrate deploy against the disposable local database. */
export function migrateDeploy(db) {
  const url = adminUrl(db);
  const res = spawnSync('npx', ['prisma', 'migrate', 'deploy'], {
    cwd: WEB_DIR,
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
    timeout: 300000,
  });
  return {
    ok: res.status === 0,
    stdout: (res.stdout || '').slice(-4000),
    stderr: (res.stderr || '').slice(-2000),
  };
}

/**
 * Migration privilege closure sequence (CI-identical): revocation →
 * independent verification → NumberMigrationGate CLOSED → runtime probes.
 * Throws on the first violation (fail-closed).
 */
export async function migrationClosure(db) {
  const c = await adminClient(db);
  const results = {};
  try {
    await c.query(`REVOKE CREATE ON SCHEMA public FROM sanad_migrator`);
    await c.query(`REVOKE sanad_ledger_owner FROM sanad_migrator`);
    results.membershipRevoked = true;

    await c.query(`
      DO $closure$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_auth_members m
                     JOIN pg_roles g ON g.oid = m.roleid
                     JOIN pg_roles r ON r.oid = m.member
                    WHERE g.rolname = 'sanad_ledger_owner'
                      AND r.rolname IN ('sanad_migrator', 'sanad_tool')) THEN
          RAISE EXCEPTION 'CLOSURE-FAILED (N4): temporary membership survives';
        END IF;
        IF has_schema_privilege('sanad_migrator', 'public', 'CREATE') THEN
          RAISE EXCEPTION 'CLOSURE-FAILED: temporary CREATE survives for sanad_migrator';
        END IF;
        IF has_schema_privilege('sanad_ledger_owner', 'public', 'CREATE') THEN
          RAISE EXCEPTION 'CLOSURE-FAILED: schema-CREATE survives for sanad_ledger_owner';
        END IF;
        IF has_function_privilege('sanad_app', 'sanad_auth_lookup_user_by_email(text)', 'EXECUTE') THEN
          RAISE EXCEPTION 'CLOSURE-FAILED: login hash lookup must NOT be executable by sanad_app';
        END IF;
        IF has_function_privilege('sanad_app', 'sanad_auth_session_create(text, text, bigint)', 'EXECUTE') THEN
          RAISE EXCEPTION 'CLOSURE-FAILED: session minting must NOT be executable by sanad_app';
        END IF;
        IF NOT has_function_privilege('sanad_authenticator', 'sanad_auth_lookup_user_by_email(text)', 'EXECUTE') OR
           NOT has_function_privilege('sanad_authenticator', 'sanad_auth_session_create(text, text, bigint)', 'EXECUTE') THEN
          RAISE EXCEPTION 'CLOSURE-FAILED: authenticator plane EXECUTE missing';
        END IF;
        IF NOT has_function_privilege('sanad_app', 'allocate_doc_number(text, text)', 'EXECUTE') OR
           NOT has_function_privilege('sanad_app', 'allocate_request_number(int)', 'EXECUTE') OR
           NOT has_function_privilege('sanad_app', 'rf2_scope_gate(text, text)', 'EXECUTE') THEN
          RAISE EXCEPTION 'CLOSURE-FAILED: allocator EXECUTE missing for sanad_app';
        END IF;
        IF has_function_privilege('sanad_app', 'report_number_anomaly(text, text, text)', 'EXECUTE') OR
           has_function_privilege('sanad_app', 'rf2_backfill_scopes()', 'EXECUTE') THEN
          RAISE EXCEPTION 'CLOSURE-FAILED: administration functions must stay app-unreachable';
        END IF;
        -- ORDER 17: the settlement function must ALSO stay app-unreachable
        IF has_function_privilege('sanad_app', 'settle_doc_counter_scope(text, text, text)', 'EXECUTE') THEN
          RAISE EXCEPTION 'CLOSURE-FAILED: settle_doc_counter_scope must stay Test-Administration-only';
        END IF;
        IF has_table_privilege('sanad_app', '"NumberLedger"', 'SELECT') OR
           has_table_privilege('sanad_app', '"NumberScopeState"', 'SELECT') OR
           has_table_privilege('sanad_app', '"DocCounter"', 'SELECT') THEN
          RAISE EXCEPTION 'CLOSURE-FAILED: sanad_app must hold NO privileges on ledger tables';
        END IF;
      END $closure$;`);
    results.privilegeClosureVerified = true;

    await c.query(`
      DO $runtime$ BEGIN
        SET ROLE sanad_app;
        DECLARE refused boolean := false;
        BEGIN
          BEGIN
            PERFORM allocate_doc_number('NOT-A-KIND', 'ci-probe-tenant');
          EXCEPTION
            WHEN insufficient_privilege THEN RAISE EXCEPTION 'N5-FAILED: allocator EXECUTE missing';
            WHEN OTHERS THEN refused := true;
          END;
          IF NOT refused THEN RAISE EXCEPTION 'N5-FAILED: unauthorized allocation NOT refused'; END IF;
          BEGIN
            INSERT INTO "NumberLedger" ("id") VALUES ('closure-probe');
            RAISE EXCEPTION 'N5-FAILED: app INSERT on NumberLedger NOT refused';
          EXCEPTION WHEN insufficient_privilege THEN NULL; END;
          RESET ROLE;
        END;
      END $runtime$;`);
    results.runtimeProbesPassed = true;

    const mig = await c.query(`
      SELECT count(*)::int AS applied,
             count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)::int AS broken
        FROM "_prisma_migrations"`);
    results.migrations = mig.rows[0];
    const gate = await c.query(`SELECT rf2_close_migration_gate()`);
    results.migrationGate = gate.rows[0];
    const gateRow = await c.query(
      `SELECT status FROM "NumberMigrationGate" WHERE gate='TEMPORARY_MEMBERSHIP'`);
    results.migrationGateStatus = gateRow.rows[0]?.status ?? 'ABSENT';
    if (results.migrations.applied !== 10 || results.migrations.broken !== 0) {
      throw new Error(`MIGRATION-VERIFY-FAILED: applied=${results.migrations.applied} broken=${results.migrations.broken} (expected 10 applied, 0 broken — 7 historical, the ORDER 17 settlement function, the ORDER 17-R2 User.createdAt INSERT grant, and the ORDER 17-R3 quotation payload item-order correction)`);
    }
    if (results.migrationGateStatus !== 'CLOSED') {
      throw new Error(`GATE-FAILED: NumberMigrationGate=${results.migrationGateStatus}`);
    }
  } finally { await c.end(); }
  return results;
}
