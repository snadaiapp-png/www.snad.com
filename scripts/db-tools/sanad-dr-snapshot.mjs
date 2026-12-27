#!/usr/bin/env node
/**
 * sanad-dr-snapshot.mjs — RF-2 HARDENING §5: trusted backup manifest v2.
 *
 * Runs as TEST ADMINISTRATION (DATABASE_URL must be the administration URL —
 * never sanad_app, never the tooling identity) and produces:
 *   <outDir>/<db>-<ts>.dump             — pg_dump -Fc
 *   <outDir>/restore-manifest.json      — manifest v2, HMAC-signed
 *
 * Manifest v2 contract (fields are validated by sanad-dr-reconcile.mjs):
 *   version        = 2
 *   createdUtc     — snapshot time (freshness check; reconcile refuses older
 *                    than --max-age-hours, default 24)
 *   dbId           — deployment identity (SANAD_DR_DB_ID; reconcile matches it
 *                    against the live restore-gate reference identity)
 *   head           — repo HEAD at snapshot time (provenance)
 *   dumpFile       — dump file name
 *   dumpSha256     — dump integrity (reconcile re-hashes the dump file)
 *   scopes[]       — {kind, scope, status, hwm, ledgerMax} per numbering scope
 *   tool           — 'sanad-dr-snapshot.mjs v2'
 *   hmac           — HMAC-SHA256 over the canonical payload with the
 *                    reference-directory key (SANAD_DR_REFERENCE_DIR).
 *                    SHA256 of the dump alone is NOT treated as authenticity:
 *                    the manifest is signed, and the key lives outside the
 *                    restored database.
 *
 * Scope states are captured from the DB (Test Administration read) — the
 * manifest NEVER invents numbers: it records only what the ledger/states hold.
 */
import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const outDir = process.argv[2];
if (!outDir) {
  console.error('usage: node sanad-dr-snapshot.mjs <out-dir>');
  process.exit(2);
}
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) { console.error('DATABASE_URL required (Test Administration identity)'); process.exit(2); }

const url = new URL(DATABASE_URL);
const dbName = url.pathname.replace(/^\//, '') || 'postgres';
const dbId = process.env.SANAD_DR_DB_ID || 'local-dev';
const refDir = process.env.SANAD_DR_REFERENCE_DIR || path.join(process.cwd(), '.sanad-dr');
mkdirSync(outDir, { recursive: true });

function psql(sql) {
  return execFileSync('psql', [DATABASE_URL, '-X', '-v', 'ON_ERROR_STOP=1', '-tAc', sql], { encoding: 'utf8' }).trim();
}

// 1) dump (Test Administration performs the physical/logical backup)
const ts = new Date().toISOString().replace(/[:.]/g, '').replace('T', 'T').slice(0, 15) + 'Z';
const dumpFile = `${dbName}-${ts}.dump`;
const dumpPath = path.join(outDir, dumpFile);
execFileSync('pg_dump', [DATABASE_URL, '-Fc', '-f', dumpPath], { stdio: ['ignore', 'inherit', 'inherit'] });
const dumpSha256 = createHash('sha256').update(readFileSync(dumpPath)).digest('hex');

// 2) scope states from the DB (evidence read, Test Administration)
let head = 'unknown';
try {
  head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', cwd: path.join(process.cwd(), '..') }).trim();
} catch { /* outside a repo — keep 'unknown' */ }

const scopeRows = psql(`SELECT coalesce(json_agg(row_to_json(t))::text,'[]')
  FROM (SELECT kind, scope, status, hwm,
        (SELECT coalesce(max(l.seq),0) FROM "NumberLedger" l WHERE l.kind=s.kind AND l.scope=s.scope) AS "ledgerMax"
        FROM "NumberScopeState" s ORDER BY kind, scope) t`);

// 3) manifest v2 payload + HMAC (key = reference directory key, outside the DB)
mkdirSync(refDir, { recursive: true });
const keyPath = path.join(refDir, 'reference.key');
if (!existsSync(keyPath)) {
  writeFileSync(keyPath, randomBytes(32).toString('hex'), { mode: 0o600 });
}
const key = Buffer.from(readFileSync(keyPath, 'utf8').trim(), 'hex');

const payload = JSON.stringify({
  version: 2,
  createdUtc: new Date().toISOString(),
  dbId,
  head,
  dumpFile,
  dumpSha256,
  dumpBytes: statSync(dumpPath).size,
  database: dbName,
  scopes: JSON.parse(scopeRows),
  tool: 'sanad-dr-snapshot.mjs v2',
});
const manifest = JSON.stringify({ payload, hmac: createHmac('sha256', key).update(payload).digest('hex') }, null, 2);
const manifestPath = path.join(outDir, 'restore-manifest.json');
const tmp = manifestPath + '.tmp';
writeFileSync(tmp, manifest, { mode: 0o600 });
renameSync(tmp, manifestPath);

console.log(`dump: ${dumpPath} (${statSync(dumpPath).size} bytes)`);
console.log(`dump_sha256: ${dumpSha256}`);
console.log(`manifest: ${manifestPath} (v2, HMAC-signed, dbId=${dbId}, scopes=${JSON.parse(scopeRows).length})`);
console.log('RFH_DR_SNAPSHOT_OK');
