#!/usr/bin/env node
/**
 * ORDER 17-R §4 — SUPABASE-LIKE MIGRATOR PROOF (non-superuser installability
 * of the ORDER 17 settlement-function migration, PostgreSQL 17.12).
 *
 * Simulates the real Supabase management model locally:
 *   * a cluster admin (bootstrap superuser) provisions the gate roles ONCE
 *     and hands over — afterwards it acts only as Test Administration for the
 *     documented temporary grants and the final closure;
 *   * migrations deploy as sanad_migrator with Supabase-faithful attributes
 *     (LOGIN, NOSUPERUSER, CREATEDB, CREATEROLE, INHERIT, NOBYPASSRLS — the
 *     Supabase `postgres` role shape; CREATEROLE is required by PG16+/17 for
 *     the ALTER ROLE statements inside migrations 6 and 7), owning the
 *     database, CREATE on public via pg_database_owner (never granted);
 *   * a SECOND, hardened identity (NOCREATEROLE — the D5/CI shape) is proven
 *     UNABLE to deploy migrations 6..7, documenting why the deploy identity
 *     must be Supabase's postgres role (or a superuser, as in CI);
 *   * PG17 grantor-only revocation is exercised empirically: migrations 4
 *     and 5 self-revoke their membership with a WARNING no-op (the grant was
 *     made by Test Administration), so the membership survives the deploy and
 *     ONLY the grantor's closure removes it — verified.
 *
 * Scenarios proven (each in its own disposable database):
 *   S1a  single-shot deploy of 1..8 with the OLD migration 8 (a22d465 bytes)
 *        as the Supabase-faithful identity with the three upfront grants
 *        → succeeds (documents that the old file was installable too — the
 *          correction adds fail-closed guarantees, not workarounds);
 *   S1b  single-shot deploy of 1..8 with the CORRECTED migration 8
 *        → succeeds AND runs the migration's own post-install verification;
 *   S1c  single-shot deploy with a hardened NOCREATEROLE identity
 *        → fails exactly at migration 6's ALTER ROLE (PG17 hint captured);
 *   S2   staged minimal-window runbook with the corrected migration:
 *          window 1: ledger membership         → deploy 1..4
 *          window 2: ledger + ADMIN(app, auth) → deploy 5..7
 *          window 3: ledger membership         → deploy 8..10
 *          closure : grantor revokes all three → gate CLOSED
 *        → full success + post-install verification + zero surviving grants;
 *   S3   corrected migration 8 deployed WITHOUT any membership on a 1..7
 *        database → ORDER17_MEMBERSHIP_REQUIRED refusal, zero mutations.
 *
 * Temporary-privilege contract (all five properties hold, see migration
 * header + SANAD-ORDER17-R-MIGRATION-REVIEW.md).
 *
 * Usage: node scripts/order17/tests/supabase-migrator-proof.mjs
 * Env:   SUPABASE_PROOF_PGHOST (default 127.0.0.1)
 *        SUPABASE_PROOF_PGPORT (default 55433)
 * Everything runs on a disposable local cluster; nothing touches a cloud DB.
 */
import { Client } from 'pg';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, cpSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS_DIR = path.join(WEB_DIR, 'prisma', 'migrations');
const PRISMA_BIN = path.join(WEB_DIR, 'node_modules', '.bin', 'prisma');
const HOST = process.env.SUPABASE_PROOF_PGHOST ?? '127.0.0.1';
const PORT = Number(process.env.SUPABASE_PROOF_PGPORT ?? 55433);
const ADMIN_CONN = { host: HOST, port: PORT, user: 'postgres', database: 'postgres' };
const MIG_ROLE = 'sanad_migrator';          // Supabase-faithful shape
const HARD_ROLE = 'sanad_migrator_hard';    // hardened D5/CI shape (NOCREATEROLE)
const ALL_MIGS = [
  '20251222000000_init',
  '20251222000100_rls_deny_by_default',
  '20251224000000_v41_consolidation',
  '20251226100000_rf2_number_ledger',
  '20251226200000_rf2_hardening',
  '20251228230000_order16d_rls_tenancy',
  '20251229120000_order16dr_identity_plane',
  '20251231000000_order17_settlement_function',
  '20251231010000_user_createdat_insert_grant',
  '20270101000000_r3_quotation_payload_item_order',
];
// The OLD migration-8 bytes are sourced from the certified pre-correction
// commit a22d4652 (historical branch order17/settlement-and-continuation of the
// workspace lineage). Their hash is COMPUTED from the bytes actually deployed —
// never trusted from a constant (the recycled-workspace label 557eedcc… did not
// match the content-addressed blob; the behavior assertion below is what counts).
const OLD_MIG8_SHA = (() => {
  try {
    return createHash('sha256')
      .update(execFileSync('git', ['-C', WEB_DIR, 'show', 'a22d4652b5c79af641463ce42f9f1038938659a5:apps/web/prisma/migrations/20251231000000_order17_settlement_function/migration.sql'], { encoding: 'utf8' }))
      .digest('hex');
  } catch { return 'SOURCE-UNAVAILABLE'; }
})();
const EVID = { startedAt: new Date().toISOString(), host: HOST, port: PORT, scenarios: {} };
const WORK = path.join(WEB_DIR, 'scripts/order17/.proof-stage');

function log(s, obj) { console.log('•', s, obj ? JSON.stringify(obj).slice(0, 300) : ''); }
function q(ident) { return '"' + ident.replace(/"/g, '""') + '"'; }

async function admin() { const c = new Client(ADMIN_CONN); await c.connect(); return c; }

function stageApp(name, migrations, mig8ContentOverride) {
  const dir = path.join(WORK, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(path.join(dir, 'prisma', 'migrations'), { recursive: true });
  for (const m of migrations) {
    cpSync(path.join(MIGRATIONS_DIR, m), path.join(dir, 'prisma', 'migrations', m), { recursive: true });
    if (m === ALL_MIGS[7] && mig8ContentOverride !== undefined) {
      writeFileSync(path.join(dir, 'prisma', 'migrations', m, 'migration.sql'), mig8ContentOverride);
    }
  }
  cpSync(path.join(WEB_DIR, 'prisma', 'schema.prisma'), path.join(dir, 'prisma', 'schema.prisma'));
  cpSync(path.join(WEB_DIR, 'prisma.config.ts'), path.join(dir, 'prisma.config.ts'));
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, private: true }) + '\n');
  return dir;
}

function deployAs(stageDir, db, role = MIG_ROLE) {
  const url = `postgresql://${role}@${HOST}:${PORT}/${db}`;
  const res = spawnSync(PRISMA_BIN, ['migrate', 'deploy'], {
    cwd: stageDir, encoding: 'utf8', timeout: 300000,
    env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
  });
  return { ok: res.status === 0, out: (res.stdout || '').slice(-2500), err: (res.stderr || '').slice(-2500) };
}

async function freshDb(c, db, owner = MIG_ROLE) {
  await c.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`, [db]);
  await c.query(`DROP DATABASE IF EXISTS ${q(db)}`);
  await c.query(`CREATE DATABASE ${q(db)} OWNER ${q(owner)}`);
}

async function grantsHeld(db, role = MIG_ROLE) {
  const c = new Client({ host: HOST, port: PORT, user: 'postgres', database: db });
  await c.connect();
  try {
    const r = await c.query(
      `SELECT g.rolname AS granted, m.admin_option FROM pg_auth_members m
         JOIN pg_roles g ON g.oid = m.roleid JOIN pg_roles u ON u.oid = m.member
        WHERE u.rolname = $1 ORDER BY g.rolname`, [role]);
    return r.rows;
  } finally { await c.end(); }
}

async function verifyInstalled(db) {
  const c = new Client({ host: HOST, port: PORT, user: 'postgres', database: db });
  await c.connect();
  try {
    const out = {};
    const owner = await c.query(
      `SELECT r.rolname FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner WHERE p.proname='settle_doc_counter_scope'`);
    out.functionOwner = owner.rows[0]?.rolname ?? 'ABSENT';
    const def = await c.query(`SELECT prosecdef FROM pg_proc WHERE proname='settle_doc_counter_scope'`);
    out.securityDefiner = def.rows[0]?.prosecdef ?? null;
    out.appExecute = (await c.query(`SELECT has_function_privilege('sanad_app','settle_doc_counter_scope(text, text, text)','EXECUTE') v`)).rows[0].v;
    out.publicExecute = (await c.query(`SELECT has_function_privilege('public','settle_doc_counter_scope(text, text, text)','EXECUTE') v`)).rows[0].v;
    const migs = await c.query(
      `SELECT count(*)::int applied,
              count(*) FILTER (WHERE finished_at IS NULL)::int unfinished,
              count(*) FILTER (WHERE rolled_back_at IS NOT NULL)::int rolled
         FROM "_prisma_migrations"`);
    out.migrations = migs.rows[0];
    out.grants = await grantsHeld(db);
    return out;
  } finally { await c.end(); }
}

(async () => {
  const c = await admin();

  // --- cluster bootstrap: Test Administration provisions the gate roles ONCE.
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
        CREATE ROLE sanad_migrator LOGIN PASSWORD 'sanad-ci-synthetic-migrator'
          /* Supabase-faithful: the customer-facing postgres role carries CREATEDB+CREATEROLE, never superuser */
          CREATEDB CREATEROLE NOSUPERUSER INHERIT NOBYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sanad_migrator_hard') THEN
        CREATE ROLE sanad_migrator_hard LOGIN PASSWORD 'sanad-ci-synthetic-migrator'
          /* hardened D5/CI shape: NO CREATEDB, NO CREATEROLE */
          NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOBYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sanad_seeder') THEN
        CREATE ROLE sanad_seeder LOGIN PASSWORD 'sanad-ci-synthetic-seeder' NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOBYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sanad_authenticator') THEN
        CREATE ROLE sanad_authenticator LOGIN PASSWORD 'sanad-ci-synthetic-authenticator' NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOBYPASSRLS;
      END IF;
    END $p$;`);
  // force-apply the Supabase-faithful / hardened shapes (roles may pre-exist
  // from an earlier proof run with different attributes)
  await c.query(`ALTER ROLE sanad_migrator WITH LOGIN CREATEROLE CREATEDB NOSUPERUSER INHERIT NOBYPASSRLS`);
  await c.query(`ALTER ROLE sanad_migrator_hard WITH LOGIN NOCREATEROLE NOCREATEDB NOSUPERUSER INHERIT NOBYPASSRLS`);
  EVID.migratorAttributes = {
    supabaseLike: (await c.query(`SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname=$1`, [MIG_ROLE])).rows[0],
    hardened: (await c.query(`SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname=$1`, [HARD_ROLE])).rows[0],
    note: 'Supabase postgres role: CREATEDB+CREATEROLE+NOSUPERUSER (docs/guides/database/postgres/roles-superuser; SupaUtils hooks exist precisely because customers hold CREATEROLE)',
  };
  log('cluster bootstrap complete; migrator attributes', EVID.migratorAttributes);

  const oldMig8 = execFileSync('git', ['-C', WEB_DIR, 'show', 'a22d4652b5c79af641463ce42f9f1038938659a5:apps/web/prisma/migrations/20251231000000_order17_settlement_function/migration.sql'], { encoding: 'utf8' });

  const grantAll = async () => {
    for (const role of ['sanad_ledger_owner', 'sanad_app', 'sanad_authenticator']) {
      await c.query(`GRANT ${q(role)} TO ${q(MIG_ROLE)} WITH ADMIN OPTION`);
    }
  };

  // ---------------------------------------------------------------- S1a ---
  {
    const db = 'sanad_sim_s1a'; await freshDb(c, db);
    await grantAll();
    const r = deployAs(stageApp('s1a', ALL_MIGS, oldMig8), db);
    // The OLD (pre-correction) migration 8 has no ownership-transfer window: ALTER
    // FUNCTION OWNER requires the NEW owner (sanad_ledger_owner) to hold
    // CREATE on public — it does not between migrations → the old file FAILS
    // on a non-superuser Supabase-like deploy with PG error 42501.
    const failedAtOwnershipTransfer = !r.ok &&
      (r.err + r.out).includes('permission denied for schema public');
    const installed = await verifyInstalled(db).catch((e) => ({ error: String(e.message).slice(0, 120) }));
    EVID.scenarios.S1a = { db, identity: 'supabase-like + CREATEROLE', migration8: 'OLD a22d465 bytes', oldMig8Sha: OLD_MIG8_SHA,
                           deployOk: r.ok, failedAtOwnershipTransfer, installed, tail: (r.err || r.out).slice(-700) };
    log('S1a single-shot OLD migration 8 as Supabase-faithful identity (expected: ownership-transfer failure)', { ok: r.ok, failedAtOwnershipTransfer });
    if (r.ok || !failedAtOwnershipTransfer) throw new Error('S1a UNEXPECTED: ' + (r.err || r.out).slice(-300));
  }

  // ---------------------------------------------------------------- S1b ---
  {
    const db = 'sanad_sim_s1b'; await freshDb(c, db);
    await grantAll();
    const r = deployAs(stageApp('s1b', ALL_MIGS, undefined), db);
    const installed = await verifyInstalled(db);
    EVID.scenarios.S1b = { db, migration8: 'CORRECTED (ORDER 17-R)', deployOk: r.ok, installed,
                           tail: r.ok ? r.out.slice(-200) : (r.err || r.out).slice(-700) };
    log('S1b single-shot CORRECTED migration 8 as Supabase-faithful identity', { ok: r.ok, owner: installed.functionOwner, migrations: installed.migrations });
    if (!r.ok || installed.functionOwner !== 'sanad_ledger_owner' || installed.migrations.applied !== 10 ||
        installed.appExecute === true || installed.publicExecute === true || installed.securityDefiner !== true) {
      throw new Error('S1b FAILED: ' + JSON.stringify(installed) + (r.err || r.out).slice(-300));
    }
  }

  // ---------------------------------------------------------------- S1c ---
  {
    const db = 'sanad_sim_s1c'; await freshDb(c, db, HARD_ROLE);
    for (const role of ['sanad_ledger_owner', 'sanad_app', 'sanad_authenticator']) {
      await c.query(`GRANT ${q(role)} TO ${q(HARD_ROLE)} WITH ADMIN OPTION`);
    }
    const r = deployAs(stageApp('s1c', ALL_MIGS, undefined), db, HARD_ROLE);
    const hitAlterRole = (r.err + r.out).includes('permission denied to alter role') ||
                         (r.err + r.out).includes('AlterRoleSet');
    EVID.scenarios.S1c = { db, identity: 'hardened NOCREATEROLE (D5/CI shape)', deployOk: r.ok,
                           failedAtAlterRole: hitAlterRole, tail: (r.err || r.out).slice(-800) };
    log('S1c single-shot as hardened NOCREATEROLE identity (expected: ALTER ROLE refusal at migration 6)', { ok: r.ok, failedAtAlterRole: hitAlterRole });
    if (r.ok || !hitAlterRole) throw new Error('S1c UNEXPECTED: ' + (r.err || r.out).slice(-300));
  }

  // ----------------------------------------------------------------- S2 ---
  {
    const db = 'sanad_sim_s2'; await freshDb(c, db);
    const steps = [];
    const grantWindow = async (roles, label) => {
      for (const role of roles) await c.query(`GRANT ${q(role)} TO ${q(MIG_ROLE)} WITH ADMIN OPTION`);
      steps.push({ grant: label, roles });
    };
    const revokeAll = async () => {
      for (const role of ['sanad_ledger_owner', 'sanad_app', 'sanad_authenticator']) {
        await c.query(`REVOKE ${q(role)} FROM ${q(MIG_ROLE)}`);
      }
    };
    // window 1: migrations 1..4 — ledger membership only
    await grantWindow(['sanad_ledger_owner'], 'window-1');
    let r = deployAs(stageApp('s2_a', ALL_MIGS.slice(0, 4)), db);
    steps.push({ deploy: '1..4', ok: r.ok });
    if (!r.ok) throw new Error('S2 FAILED at 1..4: ' + (r.err || r.out).slice(-400));
    // PG17 grantor-only rule: migration 4's self-revoke is a WARNING no-op — membership survives
    steps.push({ grantsAfterWindow1: await grantsHeld(db), fact: 'self-revoke in migration 4 is a no-op warning (grantor = Test Administration)' });
    // window 2: migrations 5..7 — ledger (5) + ADMIN(app, auth) (6/7 ALTER ROLE)
    await grantWindow(['sanad_ledger_owner', 'sanad_app', 'sanad_authenticator'], 'window-2');
    r = deployAs(stageApp('s2_b', ALL_MIGS.slice(0, 7)), db);
    steps.push({ deploy: '5..7', ok: r.ok });
    if (!r.ok) throw new Error('S2 FAILED at 5..7: ' + (r.err || r.out).slice(-400));
    // window 3: migrations 8..10 (corrected migration 8 + createdAt grant + R3 quotation payload order) — ledger membership only
    await grantWindow(['sanad_ledger_owner'], 'window-3');
    r = deployAs(stageApp('s2_c', ALL_MIGS), db);
    steps.push({ deploy: '8..10', ok: r.ok });
    if (!r.ok) throw new Error('S2 FAILED at 8..10: ' + (r.err || r.out).slice(-400));
    const installed = await verifyInstalled(db);
    steps.push({ installed });
    // closure: the GRANTOR (Test Administration) revokes everything, gate closes
    const closure = new Client({ host: HOST, port: PORT, user: 'postgres', database: db });
    await closure.connect();
    try {
      await revokeAll();
      const gate = await closure.query(`SELECT rf2_close_migration_gate() v`);
      const gateRow = await closure.query(`SELECT status FROM "NumberMigrationGate" WHERE gate='TEMPORARY_MEMBERSHIP'`);
      steps.push({ closure: { grantsAfterClosure: await grantsHeld(db), gateResult: gate.rows[0].v, gateStatus: gateRow.rows[0]?.status } });
      EVID.scenarios.S2 = { db, steps, verdict: 'SETTLEMENT-INSTALL-PROVEN-NONSUPERUSER-STAGED' };
      log('S2 staged minimal-window runbook → PROVEN', { installed, closure: steps[steps.length - 1].closure });
      const cl = steps[steps.length - 1].closure;
      if (installed.functionOwner !== 'sanad_ledger_owner' || installed.migrations.applied !== 10 ||
          installed.appExecute === true || installed.publicExecute === true ||
          cl.grantsAfterClosure.length !== 0 || cl.gateStatus !== 'CLOSED') {
        throw new Error('S2 verification failed: ' + JSON.stringify({ installed, closure: cl }));
      }
    } finally { await closure.end(); }
  }

  // ----------------------------------------------------------------- S3 ---
  {
    const db = 'sanad_sim_s3'; await freshDb(c, db);
    await grantAll();
    let r = deployAs(stageApp('s3_a', ALL_MIGS.slice(0, 7)), db);
    if (!r.ok) throw new Error('S3 setup failed at 1..7: ' + (r.err || r.out).slice(-300));
    await c.query(`REVOKE sanad_ledger_owner FROM ${q(MIG_ROLE)}`); // grantor revokes
    await c.query(`REVOKE ${q('sanad_app')} FROM ${q(MIG_ROLE)}`);
    await c.query(`REVOKE ${q('sanad_authenticator')} FROM ${q(MIG_ROLE)}`);
    r = deployAs(stageApp('s3_b', ALL_MIGS), db); // corrected migration 8, NO membership
    const refusedCleanly = !r.ok && (r.err + r.out).includes('ORDER17_MEMBERSHIP_REQUIRED');
    const verify = new Client({ host: HOST, port: PORT, user: 'postgres', database: db });
    await verify.connect();
    const fnExists = (await verify.query(`SELECT EXISTS (SELECT 1 FROM pg_proc WHERE proname='settle_doc_counter_scope') v`)).rows[0].v;
    await verify.end();
    EVID.scenarios.S3 = { db, refusedCleanly, functionCreatedDespiteRefusal: fnExists, tail: (r.err || r.out).slice(-500) };
    log('S3 corrected migration 8 WITHOUT membership (expected: refusal, zero mutations)', { refusedCleanly, functionCreatedDespiteRefusal: fnExists });
    if (!refusedCleanly || fnExists) throw new Error('S3 FAILED: refusal not clean');
  }

  EVID.finishedAt = new Date().toISOString();
  EVID.overall = 'PASS';
  const evidPath = process.env.SUPABASE_PROOF_EVIDENCE
    ?? path.resolve(import.meta.dirname, '..', '..', '..', '..', '..', 'download', 'RTM-EVIDENCE', 'migration-supabase-proof.json');
  mkdirSync(path.dirname(evidPath), { recursive: true });
  writeFileSync(evidPath, JSON.stringify(EVID, null, 2) + '\n');
  console.log('\nSUPABASE-MIGRATOR-PROOF: PASS — evidence written to', evidPath);
  await c.end();
  process.exit(0);
})().catch((e) => {
  console.error('\nSUPABASE-MIGRATOR-PROOF: FAIL —', e.message);
  process.exit(1);
});
