/* SNAD — Backup & restore verification on ISOLATED local PostgreSQL.
 * Phases: (1) logical backup of all public tables, (2) fresh DB + official
 * prisma migrations (final schema), (3) data restore, (4) integrity checks.
 * Local-only synthetic data. Credentials read from local configuration, never
 * printed.
 *
 * V4.1 recovery FIX-02 — portable: no absolute machine paths. Configuration is
 * explicit and the run is refused when it is missing:
 *   SANAD_LOCAL_DB_URL       connection URL of the isolated local DB (preferred), OR
 *   SANAD_LOCAL_DB_URL_FILE  file containing that URL
 *                            (default: <repo-root>/.local/local-db-url.txt)
 *   SANAD_PG_MODULE          optional explicit path to the "pg" module
 *                            (default: apps/web/node_modules, repo node_modules,
 *                            then standard resolution)
 *   SANAD_DUMP_FILE          optional dump output path
 *                            (default: /tmp/snad_local_logical_backup.json)
 * Safety guards: refuses any non-loopback host and any database outside the
 * isolated local allow-list — a production database is never touched; writes
 * go only to the isolated local instance. */
const fs = require('fs');
const path = require('path');

const SCRIPT_DIR = __dirname;                      // <repo>/scripts
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const APP_ROOT = path.join(REPO_ROOT, 'apps/web');

function resolvePg() {
  const candidates = [
    process.env.SANAD_PG_MODULE,
    path.join(APP_ROOT, 'node_modules', 'pg'),
    path.join(REPO_ROOT, 'node_modules', 'pg'),
  ].filter(Boolean);
  for (const c of candidates) {
    try { return require(c); } catch (e) { /* try next candidate */ }
  }
  try { return require('pg'); } catch (e) { /* standard resolution failed */ }
  console.error('REFUSED: the "pg" module was not found. Install it in apps/web (npm i pg) or point SANAD_PG_MODULE at an existing installation.');
  process.exit(2);
}

function readDbUrl() {
  if (process.env.SANAD_LOCAL_DB_URL && process.env.SANAD_LOCAL_DB_URL.trim()) {
    return process.env.SANAD_LOCAL_DB_URL.trim();
  }
  const candidates = [];
  if (process.env.SANAD_LOCAL_DB_URL_FILE) candidates.push(process.env.SANAD_LOCAL_DB_URL_FILE);
  candidates.push(path.join(REPO_ROOT, '.local', 'local-db-url.txt'));
  for (const f of candidates) {
    try { return fs.readFileSync(f, 'utf8').trim(); } catch (e) { /* try next candidate */ }
  }
  console.error(`REFUSED: isolated-local-DB configuration missing. Set SANAD_LOCAL_DB_URL or SANAD_LOCAL_DB_URL_FILE (default: ${path.join(REPO_ROOT, '.local', 'local-db-url.txt')}).`);
  process.exit(2);
}

const SRC_URL = readDbUrl();

// Production guard: loopback hosts only, isolated local DB names only.
let parsed;
try { parsed = new URL(SRC_URL); } catch (e) {
  console.error('REFUSED: configured DB URL is not a valid URL (never printed).');
  process.exit(2);
}
const host = parsed.hostname.replace(/^\[|\]$/g, '');
if (!['127.0.0.1', '::1', 'localhost'].includes(host)) {
  console.error('REFUSED: configured host is not an isolated loopback host (production databases are never touched).');
  process.exit(3);
}
const dbName = parsed.pathname.replace(/^\//, '').split('?')[0];
if (!['snad_local', 'snad_test', 'snad_restore', 'snad_restore_test'].includes(dbName)) {
  console.error('REFUSED: configured database is outside the isolated local allow-list.');
  process.exit(3);
}

const { Client } = resolvePg();
// F8: independent operation permission — the verify operation must be
// explicitly authorized before any connection is attempted.
const ALLOW = (process.env.SANAD_DB_TOOL_ALLOW || '').split(',').filter(Boolean);
if (!ALLOW.includes('verify')) {
  console.error('REFUSED: operation \'verify\' is not authorized for this tool (set SANAD_DB_TOOL_ALLOW=verify).');
  process.exit(3);
}
// Least privilege (§9): the data-move phase sets session_replication_role =
// replica — a SUPERUSER-only parameter. This verification-only tool therefore
// REQUIRES the isolated testbed's Test Administration identity and refuses
// every other identity fail-closed, so the application identity is never
// elevated for test tooling and the tool never runs with mixed privileges.
const urlUser = decodeURIComponent(parsed.username || '');
if (!urlUser || urlUser !== 'postgres') {
  console.error('REFUSED: this verification tool requires the Test Administration identity of the isolated testbed (session_replication_role is SUPERUSER-only); restricted identities are refused before any connection. The application role is never granted this privilege.');
  process.exit(2);
}
const ADMIN_URL = SRC_URL.replace(/\/[^/?]+(\?.*)?$/, '/postgres');
const RESTORE_DB = 'snad_restore_test';
const RESTORE_URL = SRC_URL.replace(/\/[^/?]+(\?.*)?$/, '/' + RESTORE_DB);
const DUMP_FILE = process.env.SANAD_DUMP_FILE || '/tmp/snad_local_logical_backup.json';

async function connect(url) {
  const c = new Client({ connectionString: url });
  await c.connect();
  return c;
}

async function main() {
  const report = [];
  const requiredMissing = [];
  const src = await connect(SRC_URL);

  // ---- 1) enumerate tables + counts
  const { rows: tables } = await src.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name`);
  report.push(`TABLES=${tables.length}`);
  const srcCounts = {};
  for (const t of tables) {
    const { rows } = await src.query(`SELECT count(*)::int AS n FROM "${t.table_name}"`);
    srcCounts[t.table_name] = rows[0].n;
  }
  const totalRows = Object.values(srcCounts).reduce((a, b) => a + b, 0);
  report.push(`SOURCE_TOTAL_ROWS=${totalRows}`);

  // ---- 2) logical backup (full row data, parameter-safe JSON)
  const dump = { createdAt: new Date().toISOString(), tables: {} };
  for (const t of tables) {
    const { rows } = await src.query(`SELECT * FROM "${t.table_name}"`);
    dump.tables[t.table_name] = rows;
  }
  fs.writeFileSync(DUMP_FILE, JSON.stringify(dump));
  const dumpBytes = fs.statSync(DUMP_FILE).size;
  report.push(`DUMP_BYTES=${dumpBytes}`);
  // F3/F4: an empty or row-less dump can never prove a restore — fail here.
  if (dumpBytes === 0 || totalRows === 0) {
    report.push('FATAL: dump is empty or the source has zero rows — verification cannot proceed');
    console.log(report.join('\n'));
    console.log('BACKUP_RESTORE_VERDICT=FAIL');
    process.exit(1);
  }

  // ---- 3) fresh database
  const admin = await connect(ADMIN_URL);
  await admin.query(`DROP DATABASE IF EXISTS ${RESTORE_DB}`);
  await admin.query(`CREATE DATABASE ${RESTORE_DB}`);
  await admin.end();
  report.push('FRESH_DB_CREATED=YES');

  await src.end();

  // ---- 4) official migrations onto fresh DB (final schema path)
  const { execSync } = require('child_process');
  const env = { ...process.env, DATABASE_URL: RESTORE_URL, DIRECT_URL: RESTORE_URL };
  try {
    execSync('npx prisma migrate deploy', { cwd: APP_ROOT, env, stdio: 'pipe' });
    report.push('MIGRATIONS_ON_FRESH_DB=PASS');
  } catch (e) {
    report.push('MIGRATIONS_ON_FRESH_DB=FAIL ' + e.message.slice(0, 120));
    console.log(report.join('\n')); process.exit(1);
  }

  // ---- 5) restore data (FK triggers deferred via session_replication_role)
  const dst = await connect(RESTORE_URL);
  await dst.query('SET session_replication_role = replica');
  let restoredRows = 0;
  for (const [table, rows] of Object.entries(dump.tables)) {
    if (!rows.length) continue;
    const cols = Object.keys(rows[0]);
    const colSql = cols.map(c => `"${c}"`).join(',');
    for (const row of rows) {
      const params = cols.map((_, i) => `$${i + 1}`);
      const vals = cols.map(c => {
        const v = row[c];
        if (v === null || v === undefined) return null;
        if (typeof v === 'object' && !(v instanceof Date) && !Buffer.isBuffer(v)) return JSON.stringify(v);
        return v;
      });
      await dst.query(`INSERT INTO "${table}" (${colSql}) VALUES (${params.join(',')})`, vals);
      restoredRows++;
    }
  }
  await dst.query('SET session_replication_role = DEFAULT');
  report.push(`RESTORED_ROWS=${restoredRows}`);

  // ---- 6) row-count comparison (exclude Prisma bookkeeping table: fresh-DB
  // migrations legitimately record a superset of the source's migration rows)
  // F3/F4 additions: table-set equality + required key columns on the
  // destination, before any count comparison can be trusted.
  const { rows: dstTables } = await dst.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name`);
  const srcSet = tables.map(t => t.table_name).filter(t => t !== '_prisma_migrations').sort();
  const dstSet = dstTables.map(t => t.table_name).filter(t => t !== '_prisma_migrations').sort();
  const onlySrc = srcSet.filter(t => !dstSet.includes(t));
  const onlyDst = dstSet.filter(t => !srcSet.includes(t));
  report.push(`TABLE_SET_MATCH=${onlySrc.length === 0 && onlyDst.length === 0 ? 'YES' : 'NO'}`);
  if (onlySrc.length) report.push(`TABLES_MISSING_ON_DESTINATION=${onlySrc.join(',')}`);
  if (onlyDst.length) report.push(`TABLES_EXTRA_ON_DESTINATION=${onlyDst.join(',')}`);
  for (const [tbl, col] of [['Order', 'orderNo'], ['QuoteRequest', 'requestId'], ['Quotation', 'quoteNo'], ['DocCounter', 'current']]) {
    const { rows: cols } = await dst.query(
      `SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name=$2`, [tbl, col]);
    report.push(`REQUIRED_COLUMN ${tbl}.${col}=${cols[0].n >= 1 ? 'present' : 'MISSING'}`);
    if (cols[0].n < 1) { requiredMissing.push(`${tbl}.${col}`); }
  }
  let countMismatch = 0;
  for (const t of tables) {
    if (t.table_name === '_prisma_migrations') continue;
    const { rows } = await dst.query(`SELECT count(*)::int AS n FROM "${t.table_name}"`);
    if (rows[0].n !== (srcCounts[t.table_name] || 0)) {
      countMismatch++;
      report.push(`COUNT_MISMATCH ${t.table_name}: src=${srcCounts[t.table_name]} dst=${rows[0].n}`);
    }
  }
  report.push(`ROW_COUNTS_MATCH=${countMismatch === 0 ? 'YES' : 'NO'}`);

  // ---- 7) key synthetic records (V4.1 seed canon: SO-1050 / SN-Q-2026-000001 / QT-2083)
  const key = await dst.query(`SELECT
    (SELECT count(*)::int FROM "Order" WHERE "orderNo"='SO-1050') AS order_so1050,
    (SELECT count(*)::int FROM "QuoteRequest" WHERE "requestId"='SN-Q-2026-000001') AS qr_snq1,
    (SELECT count(*)::int FROM "Quotation" WHERE "quoteNo"='QT-2083') AS qt_2083,
    (SELECT count(*)::int FROM "DocCounter") AS doc_counters`);
  const k = key.rows[0];
  report.push(`KEY_RECORDS order_SO-1050=${k.order_so1050} quoterequest_SN-Q-2026-000001=${k.qr_snq1} quotation_QT-2083=${k.qt_2083} doccounters=${k.doc_counters}`);

  // ---- 8) FK orphan checks on restored DB
  const orph = await dst.query(`SELECT
    (SELECT count(*)::int FROM "OrderItem" oi LEFT JOIN "Order" o ON o.id=oi."orderId" WHERE o.id IS NULL) +
    (SELECT count(*)::int FROM "QuotationItem" qi LEFT JOIN "Quotation" q ON q.id=qi."quotationId" WHERE q.id IS NULL) +
    (SELECT count(*)::int FROM "CartItem" ci LEFT JOIN "Cart" c ON c.id=ci."cartId" WHERE c.id IS NULL)
    AS orphans`);
  report.push(`FK_ORPHANS=${orph.rows[0].orphans}`);

  // ---- 9) constraints present
  const cons = await dst.query(`SELECT
    (SELECT count(*)::int FROM pg_constraint WHERE contype='f') AS fks,
    (SELECT count(*)::int FROM pg_constraint WHERE contype='u') AS uniqs,
    (SELECT count(*)::int FROM pg_constraint WHERE contype='p') AS pks`);
  const cc = cons.rows[0];
  report.push(`CONSTRAINTS pks=${cc.pks} fks=${cc.fks} uniqs=${cc.uniqs}`);

  // ---- 10) restored DB runnable via app Prisma client (env-based URL; error
  // messages sanitized so the local DB password never reaches output).
  // F4: RUNNABLE=NO is a real failure, not an informational note.
  let runnable = false;
  try {
    process.env.DATABASE_URL = RESTORE_URL;
    const { PrismaClient } = require(path.join(APP_ROOT, 'node_modules', '@prisma', 'client'));
    const p = new PrismaClient();
    const tenants = await p.tenant.count();
    const products = await p.product.count();
    await p.$disconnect();
    report.push(`RESTORED_DB_RUNNABLE=YES tenants=${tenants} products=${products}`);
    runnable = true;
  } catch (e) {
    report.push('RESTORED_DB_RUNNABLE=NO ' + e.message.replace(/:\/\/[^@]*@/, '://***@').slice(0, 120));
  }

  await dst.end();
  // F4: the exit contract is honest — PASS only when every mandatory check
  // passed; PARTIAL or FAIL exits non-zero (the old VERDICT=PARTIAL + exit 0
  // vacuous path is closed).
  const pass = countMismatch === 0 && orph.rows[0].orphans === 0
    && k.order_so1050 === 1 && k.qr_snq1 === 1 && k.qt_2083 === 1
    && onlySrc.length === 0 && onlyDst.length === 0
    && requiredMissing.length === 0 && runnable;
  const verdict = pass ? 'PASS' : (requiredMissing.length || onlySrc.length || onlyDst.length ? 'FAIL' : 'PARTIAL');
  console.log(report.join('\n'));
  console.log('BACKUP_RESTORE_VERDICT=' + verdict);
  process.exit(pass ? 0 : 1);
}

main().catch(e => { console.error('FATAL', e.message); process.exit(1); });
