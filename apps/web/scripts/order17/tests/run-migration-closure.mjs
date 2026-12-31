#!/usr/bin/env node
/**
 * ORDER 17-R2 — independent migration-closure evidence (raw log battery phase).
 * Fresh disposable database → D5 provisioning → all 8 migrations → privilege
 * closure printed as JSON (no `migrate resolve`, no historical edits).
 * Usage: node scripts/order17/tests/run-migration-closure.mjs --db sanad_closure
 */
import { recreateDatabase, provisionRoles, migrateDeploy, migrationClosure } from './harness-core.mjs';

const i = process.argv.indexOf('--db');
const DB = i >= 0 ? process.argv[i + 1] : 'sanad_closure';
if (!/^[a-z0-9_]+$/.test(DB)) throw new Error('bad --db name');

await recreateDatabase(DB);
console.log(JSON.stringify({ step: 'fresh-database-recreated', db: DB }));
await provisionRoles(DB);
console.log(JSON.stringify({ step: 'D5-provisioning-roles-verified' }));
const mig = migrateDeploy(DB);
if (!mig.ok) {
  console.error('MIGRATE-DEPLOY-FAILED ' + (mig.stderr || mig.stdout).slice(-1200));
  process.exit(1);
}
console.log(JSON.stringify({ step: 'migrate-deploy-exit-0' }));
const closure = await migrationClosure(DB);
console.log('CLOSURE-JSON ' + JSON.stringify(closure));
if (closure.migrationGateStatus !== 'CLOSED') {
  console.error('GATE-NOT-CLOSED');
  process.exit(1);
}
console.log('MIGRATION-CLOSURE-OK');
