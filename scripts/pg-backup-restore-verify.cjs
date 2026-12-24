/* SNAD — Backup & restore verification on ISOLATED local PostgreSQL.
 * Phases: (1) logical backup of all public tables, (2) fresh DB + official
 * prisma migrations (final schema), (3) data restore, (4) integrity checks.
 * Local-only synthetic data. Credentials read from local file, never printed. */
const fs = require('fs');
const { Client } = require('/home/z/pglocal/node_modules/pg');

const SRC_URL = fs.readFileSync('/home/z/pglocal/local-db-url.txt', 'utf8').trim();
const ADMIN_URL = SRC_URL.replace(/\/snad_local(\?.*)?$/, '/postgres');
const RESTORE_DB = 'snad_restore_test';
const RESTORE_URL = SRC_URL.replace(/\/snad_local(\?.*)?$/, '/' + RESTORE_DB);
const DUMP_FILE = '/tmp/snad_local_logical_backup.json';

async function connect(url) {
  const c = new Client({ connectionString: url });
  await c.connect();
  return c;
}

async function main() {
  const report = [];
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
  report.push(`DUMP_BYTES=${fs.statSync(DUMP_FILE).size}`);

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
    execSync('npx prisma migrate deploy', { cwd: '/home/z/my-project/apps/web', env, stdio: 'pipe' });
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
  // messages sanitized so the local DB password never reaches output)
  try {
    process.env.DATABASE_URL = RESTORE_URL;
    delete require.cache[require.path ? '' : '/home/z/my-project/apps/web/node_modules/@prisma/client'];
    const { PrismaClient } = require('/home/z/my-project/apps/web/node_modules/@prisma/client');
    const p = new PrismaClient();
    const tenants = await p.tenant.count();
    const products = await p.product.count();
    await p.$disconnect();
    report.push(`RESTORED_DB_RUNNABLE=YES tenants=${tenants} products=${products}`);
  } catch (e) {
    report.push('RESTORED_DB_RUNNABLE=NO ' + e.message.replace(/:\/\/[^@]*@/, '://***@').slice(0, 120));
  }

  await dst.end();
  const pass = countMismatch === 0 && orph.rows[0].orphans === 0 && k.order_so1050 === 1 && k.qr_snq1 === 1 && k.qt_2083 === 1;
  console.log(report.join('\n'));
  console.log('BACKUP_RESTORE_VERDICT=' + (pass ? 'PASS' : 'PARTIAL'));
}

main().catch(e => { console.error('FATAL', e.message); process.exit(1); });
