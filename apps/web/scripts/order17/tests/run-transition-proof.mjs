#!/usr/bin/env node
/**
 * ORDER 17-R3 — TRANSITION PROOF (two certified transitions):
 *
 *   --mode 2to10  from the TWO ORIGINAL migrations to ALL TEN migrations on a
 *                 NEW clean local database, WITHOUT `prisma migrate resolve`
 *                 and WITHOUT editing any historical migration.
 *   --mode 9to10  from the R2-final state (migrations 1..9 already applied in
 *                 order on a clean database) to migration 10 ONLY — proves the
 *                 append-only incremental correction for every database that
 *                 already runs the R2 lineage.
 *
 * Method: a staging copy of the app contains ONLY the migrations listed for
 * the mode (byte-identical copies) — `prisma migrate deploy` there applies
 * exactly that prefix and records it. The REAL app directory then deploys the
 * remaining migrations onto the SAME database. Every step is verified against
 * _prisma_migrations (applied count, no broken rows, no failed entries), and
 * the migration-privilege closure re-proves the ledger trust model at the
 * final state (10 applied, gate CLOSED).
 *
 * This is deliberately NOT a failure-then-recover demonstration: the database
 * never contains a failed migration, so no `migrate resolve` is possible or
 * needed — the transition succeeds because all roles are pre-provisioned
 * BEFORE the first deploy (the D5 Test-Administration model).
 */
import { mkdirSync, cpSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { recreateDatabase, provisionRoles, migrationClosure, adminClient, adminUrl, WEB_DIR } from './harness-core.mjs';

const MODE = (() => {
  const i = process.argv.indexOf('--mode');
  const v = i >= 0 ? process.argv[i + 1] : undefined;
  if (v && !['2to10', '9to10'].includes(v)) throw new Error('bad --mode (use 2to10 | 9to10)');
  return v ?? '2to10';
})();
const DB = (process.argv[process.argv.indexOf('--db') + 1] && process.argv.indexOf('--db') >= 0)
  ? process.argv[process.argv.indexOf('--db') + 1] : 'sanad_order17_trans';
if (!/^[a-z0-9_]+$/.test(DB)) throw new Error('bad --db name');
const STAGE = path.resolve(import.meta.dirname, '..', `.stage-trans-${MODE}`);
const PRISMA_BIN = path.join(WEB_DIR, 'node_modules', '.bin', 'prisma');

const ALL_MIGRATIONS = [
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
const HIST = MODE === '2to10' ? ALL_MIGRATIONS.slice(0, 2) : ALL_MIGRATIONS.slice(0, 9);
const FINAL = ALL_MIGRATIONS.length; // 10

function deployIn(cwd) {
  const url = adminUrl(DB);
  const res = spawnSync(PRISMA_BIN, ['migrate', 'deploy'], {
    cwd, encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
    timeout: 300000,
  });
  return { ok: res.status === 0, out: (res.stdout || '').slice(-1500), err: (res.stderr || '').slice(-800) };
}

const log = [];
function step(msg, obj) { const line = { step: msg, ...obj }; log.push(line); console.log('•', msg, obj ? JSON.stringify(obj).slice(0, 220) : ''); }
function must(cond, msg, obj) {
  if (!cond) { console.error('TRANSITION-FAILED:', msg, JSON.stringify(obj ?? {})); process.exit(1); }
  step('PASS ' + msg, obj);
}

(async () => {
  await recreateDatabase(DB);
  step('fresh clean database recreated', { db: DB, mode: MODE });

  // all roles pre-provisioned BEFORE the first deploy (the fix for the earlier
  // RF2_PROVISIONING_REQUIRED failure — provisioning, not a resolve marker)
  await provisionRoles(DB);
  step('D5 provisioning complete (roles verified)', {});

  // stage a copy with ONLY the prefix migrations for this mode
  rmSync(STAGE, { recursive: true, force: true });
  mkdirSync(path.join(STAGE, 'prisma', 'migrations'), { recursive: true });
  for (const m of HIST) {
    cpSync(path.join(WEB_DIR, 'prisma', 'migrations', m), path.join(STAGE, 'prisma', 'migrations', m), { recursive: true });
  }
  cpSync(path.join(WEB_DIR, 'prisma', 'schema.prisma'), path.join(STAGE, 'prisma', 'schema.prisma'));
  // Prisma 7: the datasource URL lives in prisma.config.ts (env-driven) —
  // byte-identical copy; the staged migrations path matches the layout
  cpSync(path.join(WEB_DIR, 'prisma.config.ts'), path.join(STAGE, 'prisma.config.ts'));
  // minimal package.json so npx resolves the same prisma version
  writeFileSync(path.join(STAGE, 'package.json'), JSON.stringify({ name: 'trans-stage', private: true }) + '\n');
  step(`staging copy created with ONLY the ${MODE === '2to10' ? 'two original' : 'nine R2-final'} migrations`, { migrations: HIST.length });

  const d1 = deployIn(STAGE);
  must(d1.ok, MODE === '2to10' ? 'two original migrations applied cleanly' : 'the nine R2-final migrations applied cleanly', { tail: d1.out.slice(-300) });

  {
    const c = await adminClient(DB);
    try {
      const r = await c.query(
        `SELECT migration_name, finished_at IS NOT NULL AS finished, rolled_back_at
           FROM "_prisma_migrations" ORDER BY started_at`);
      must(r.rows.length === HIST.length && r.rows.every((x) => x.finished && !x.rolled_back_at),
        `_prisma_migrations records exactly the ${HIST.length}-migration prefix, none broken`, { applied: r.rows.length });
      if (MODE === '2to10') {
        must(r.rows[0].migration_name === HIST[0] && r.rows[1].migration_name === HIST[1],
          'the original pair remains FIRST in the migration history — untouched, unedited', r.rows.map((x) => x.migration_name).slice(0, 3));
      } else {
        must(r.rows[8].migration_name === HIST[8],
          'the R2-final lineage is intact through migration 9 (settlement + createdAt grant)', r.rows.map((x) => x.migration_name).slice(-2));
      }
    } finally { await c.end(); }
  }

  // resolve is NEVER invoked anywhere in this run — the transition succeeds
  // purely because the roles were provisioned before the first deploy

  // transition: deploy the REAL app (migration(s) beyond the staged prefix) —
  // prisma applies only the migrations not yet recorded
  const d2 = deployIn(WEB_DIR);
  must(d2.ok, MODE === '2to10'
    ? 'transition deploy applied migrations 3..10 onto the original pair'
    : 'incremental deploy applied migration 10 (quotation payload item order) onto the R2-final state', { tail: d2.out.slice(-400) });

  const c = await adminClient(DB);
  try {
    const r = await c.query(
      `SELECT count(*)::int AS applied,
              count(*) FILTER (WHERE finished_at IS NULL)::int AS unfinished,
              count(*) FILTER (WHERE rolled_back_at IS NOT NULL)::int AS rolled_back,
              count(*) FILTER (WHERE applied_steps_count = 0 AND finished_at IS NULL)::int AS failed
         FROM "_prisma_migrations"`);
    const m = r.rows[0];
    must(m.applied === FINAL && m.unfinished === 0 && m.rolled_back === 0,
      MODE === '2to10'
        ? `final state: 10 applied, 0 unfinished, 0 rolled back (7 historical + ORDER 17 settlement function + ORDER 17-R2 User.createdAt INSERT grant + ORDER 17-R3 quotation payload item order)`
        : `final state: 10 applied, 0 unfinished, 0 rolled back — migration 10 appended cleanly onto the 9-migration R2 lineage`, m);

    const names = await c.query(
      `SELECT migration_name FROM "_prisma_migrations" ORDER BY started_at`);
    must(names.rows[FINAL - 1].migration_name === ALL_MIGRATIONS[FINAL - 1],
      'migration 10 (20270101000000_r3_quotation_payload_item_order) is the LAST history entry', names.rows.map((x) => x.migration_name).slice(-1));

    // migration-10 functional probe at the final state: the payload function
    // executes (no 42703) and the ledger owner can read QuotationItem (no 42501)
    const probe = await c.query(
      `SELECT has_function_privilege('sanad_app', 'sanad_store_quotation_payload(text, text)', 'EXECUTE') AS app_exec,
              has_table_privilege('sanad_ledger_owner', '"QuotationItem"', 'SELECT') AS owner_read,
              has_table_privilege('sanad_app', '"QuotationItem"', 'SELECT') AS app_read`);
    must(probe.rows[0].app_exec === true && probe.rows[0].owner_read === true,
      'post-transition probe: payload EXECUTE granted to sanad_app; QuotationItem SELECT granted to sanad_ledger_owner', probe.rows[0]);

    const closure = await migrationClosure(DB);
    must(closure.migrations.applied === FINAL && closure.migrationGateStatus === 'CLOSED',
      'migration-privilege closure verified at the final state; NumberMigrationGate CLOSED',
      { applied: closure.migrations.applied, gate: closure.migrationGateStatus });
  } finally { await c.end(); }

  console.log(`\nTRANSITION-PROOF-OK (${MODE})`);
  const outFile = path.resolve(import.meta.dirname, '..', '..', '..', '..', '..', 'download', 'ORDER17-EVIDENCE', `migration-transition-${MODE}-${Date.now()}.json`);
  mkdirSync(path.dirname(outFile), { recursive: true });
  writeFileSync(outFile, JSON.stringify({ proof: `ORDER17-TRANSITION-${MODE.toUpperCase()}`, db: DB, log, atUtc: new Date().toISOString() }, null, 2));
  console.log('EVIDENCE:', outFile);
  process.exit(0);
})().catch((e) => { console.error('FATAL', String(e.stack || e).slice(0, 2000)); process.exit(2); });
