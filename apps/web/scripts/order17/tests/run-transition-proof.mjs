#!/usr/bin/env node
/**
 * ORDER 17 §3 — TRANSITION PROOF: from the TWO ORIGINAL migrations to the
 * seven historical migrations (+ the new ORDER 17 settlement-function
 * migration) on a NEW clean local database, WITHOUT `prisma migrate resolve`
 * and WITHOUT editing any historical migration.
 *
 * Method: a staging copy of the app contains ONLY the two original migration
 * directories (byte-identical copies) — `prisma migrate deploy` there applies
 * exactly the original pair and records them. The REAL app directory then
 * deploys the remaining migrations onto the SAME database. Every step is
 * verified against _prisma_migrations (applied count, no broken rows, no
 * failed entries), and the migration-privilege closure re-proves the ledger
 * trust model at the final state.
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

const DB = (process.argv[process.argv.indexOf('--db') + 1] && process.argv.indexOf('--db') >= 0)
  ? process.argv[process.argv.indexOf('--db') + 1] : 'sanad_order17_trans';
if (!/^[a-z0-9_]+$/.test(DB)) throw new Error('bad --db name');
const STAGE = path.resolve(import.meta.dirname, '..', '.stage-trans');
const PRISMA_BIN = path.join(WEB_DIR, 'node_modules', '.bin', 'prisma');
const HIST = ['20251222000000_init', '20251222000100_rls_deny_by_default'];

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
  step('fresh clean database recreated', { db: DB });

  // all roles pre-provisioned BEFORE the first deploy (the fix for the earlier
  // RF2_PROVISIONING_REQUIRED failure — provisioning, not a resolve marker)
  await provisionRoles(DB);
  step('D5 provisioning complete (roles verified)', {});

  // stage a copy with ONLY the two original migrations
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
  step('staging copy created with ONLY the two original migrations', { migrations: HIST });

  const d1 = deployIn(STAGE);
  must(d1.ok, 'two original migrations applied cleanly', { tail: d1.out.slice(-300) });

  {
    const c = await adminClient(DB);
    try {
      const r = await c.query(
        `SELECT migration_name, finished_at IS NOT NULL AS finished, rolled_back_at
           FROM "_prisma_migrations" ORDER BY started_at`);
      must(r.rows.length === 2 && r.rows.every((x) => x.finished && !x.rolled_back_at),
        '_prisma_migrations records exactly the original pair, none broken', r.rows);
    } finally { await c.end(); }
  }

  // resolve is NEVER invoked anywhere in this run — the transition succeeds
  // purely because the roles were provisioned before the first deploy

  // transition: deploy the REAL app (7 historical + settlement function) —
  // prisma applies only the migrations not yet recorded: 3..8
  const d2 = deployIn(WEB_DIR);
  must(d2.ok, 'transition deploy applied migrations 3..9 onto the original pair', { tail: d2.out.slice(-400) });

  const c = await adminClient(DB);
  try {
    const r = await c.query(
      `SELECT count(*)::int AS applied,
              count(*) FILTER (WHERE finished_at IS NULL)::int AS unfinished,
              count(*) FILTER (WHERE rolled_back_at IS NOT NULL)::int AS rolled_back,
              count(*) FILTER (WHERE applied_steps_count = 0 AND finished_at IS NULL)::int AS failed
         FROM "_prisma_migrations"`);
    const m = r.rows[0];
    must(m.applied === 9 && m.unfinished === 0 && m.rolled_back === 0,
      'final state: 9 applied, 0 unfinished, 0 rolled back (7 historical + ORDER 17 settlement function + ORDER 17-R2 User.createdAt INSERT grant)', m);

    const names = await c.query(
      `SELECT migration_name FROM "_prisma_migrations" ORDER BY started_at`);
    must(names.rows[0].migration_name === HIST[0] && names.rows[1].migration_name === HIST[1],
      'the original pair remains FIRST in the migration history — untouched, unedited', names.rows.map((x) => x.migration_name).slice(0, 3));

    const closure = await migrationClosure(DB);
    must(closure.migrations.applied === 9 && closure.migrationGateStatus === 'CLOSED',
      'migration-privilege closure verified at the final state; NumberMigrationGate CLOSED',
      { applied: closure.migrations.applied, gate: closure.migrationGateStatus });
  } finally { await c.end(); }

  console.log('\nTRANSITION-PROOF-OK');
  const outFile = path.resolve(import.meta.dirname, '..', '..', '..', '..', '..', 'download', 'ORDER17-EVIDENCE', `migration-transition-${Date.now()}.json`);
  mkdirSync(path.dirname(outFile), { recursive: true });
  writeFileSync(outFile, JSON.stringify({ proof: 'ORDER17-TRANSITION-2-ORIGINAL-TO-8', db: DB, log, atUtc: new Date().toISOString() }, null, 2));
  console.log('EVIDENCE:', outFile);
  process.exit(0);
})().catch((e) => { console.error('FATAL', String(e.stack || e).slice(0, 2000)); process.exit(2); });
