#!/usr/bin/env node
/**
 * ORDER 17-R2 — independent RLS proof (raw log battery phase).
 * Proves row-level-security on the prepared local battery database, using the
 * REAL identity plane (ORDER 16D-R): the RLS context is a live SESSION row
 * (app.session_id -> Session -> User), NOT a client-settable tenant string —
 * setting app.tenant_id directly must deny everything (fail-closed probe R6).
 *
 *   R1  RLS enabled + forced on the core tenant tables
 *   R2  tenant-bound session sees ONLY its own tenant rows
 *   R3  cross-tenant UPDATE/DELETE affects zero rows
 *   R4  NumberLedger inserts denied to sanad_app (append-only via owner)
 *   R5  no session => deny (unset app.session_id)
 *   R6  forged app.tenant_id without a session => deny (fail-closed)
 *   R7  PLATFORM_ADMIN session resolves to '*' and sees across tenants
 *
 * Usage: node scripts/order17/tests/run-rls-proof.mjs --db sanad_unit
 */
import { Client } from 'pg';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

function argVal(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const DB = argVal('--db', 'sanad_unit');
const OUT = argVal('--out', path.resolve(import.meta.dirname, '..', '..', '..', '..', '..', 'download', 'ORDER17-EVIDENCE'));

const admin = new Client({ host: '127.0.0.1', port: 55432, user: 'postgres', database: DB });
const asApp = (guc) => new Client({
  host: '127.0.0.1', port: 55432, user: 'sanad_app', password: 'sanad-ci-synthetic-app', database: DB,
  options: guc ? `-c ${guc}` : undefined,
});

const checks = [];
let failures = 0;
function check(label, cond, detail) {
  checks.push({ label, pass: !!cond, detail: cond ? undefined : detail });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${cond ? '' : '  — ' + JSON.stringify(detail)}`);
  if (!cond) failures++;
}

const CORE_TABLES = ['Order', 'Quotation', 'Invoice', 'Ticket', 'Product', 'NumberLedger'];
const T = { A: 'tnrlsa00000000000000000001', B: 'tnrlsb00000000000000000002' };
const U = {
  A: { id: 'userrlsa000000000000000001', email: 'rls-a@proof.test', tenant: T.A },
  B: { id: 'userrlsb000000000000000002', email: 'rls-b@proof.test', tenant: T.B },
  P: { id: 'userrlsp000000000000000003', email: 'rls-p@proof.test', tenant: null }, // PLATFORM_ADMIN
};
const FAKE_PASSWORD_HASH = 'scrypt:' + '0'.repeat(160) + ':' + '0'.repeat(128);

async function mintSession(userId, email, tenantId, role) {
  const u = await admin.query(
    `INSERT INTO "User" ("id","tenantId","email","passwordHash","name","role","status","locale")
     VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE','ar')
     ON CONFLICT ("id") DO UPDATE SET "status"='ACTIVE' RETURNING id`,
    [userId, tenantId, email, FAKE_PASSWORD_HASH, 'RLS Proof', role]);
  const token = 'rlsproof-' + userId.slice(-10) + '-' + Date.now().toString(36);
  await admin.query(
    `INSERT INTO "Session" ("id","userId","expiresAt","lastSeenAt")
     VALUES ($1,$2,clock_timestamp() + interval '1 hour', clock_timestamp())
     ON CONFLICT ("id") DO NOTHING`, [token, userId]);
  return { userId: u.rows[0].id, token };
}

(async () => {
  const startedUtc = new Date().toISOString();
  await admin.connect();
  try {
    // R1 — RLS enabled + forced on core tables
    const rls = await admin.query(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname='public' AND c.relname = ANY($1)`, [CORE_TABLES]);
    for (const t of CORE_TABLES) {
      const row = rls.rows.find((r) => r.relname === t);
      check(`R1-rls-enabled-and-forced-${t}`, row && row.relrowsecurity === true && row.relforcerowsecurity === true, row ?? 'missing');
    }
    // tenants + one order each + real sessions
    await admin.query(
      `INSERT INTO "Tenant" ("id","slug","name") VALUES ($1,'rls-proof-a','RLS Proof A'),($2,'rls-proof-b','RLS Proof B')
         ON CONFLICT (id) DO NOTHING`, [T.A, T.B]);
    for (const [tid, no] of [[T.A, 'SO-RLS-A1'], [T.B, 'SO-RLS-B1']]) {
      await admin.query(
        `INSERT INTO "Order" ("id","tenantId","orderNo") VALUES ($1,$2,$3) ON CONFLICT ("id") DO NOTHING`,
        ['ordrls' + tid.slice(-6), tid, no]);
    }
    const sA = await mintSession(U.A.id, U.A.email, U.A.tenant, 'OWNER');
    const sB = await mintSession(U.B.id, U.B.email, U.B.tenant, 'OWNER');
    const sP = await mintSession(U.P.id, U.P.email, null, 'PLATFORM_ADMIN');
    check('setup-sessions-minted', !!sA.token && !!sB.token && !!sP.token, 'session rows via seeder-identity pattern');

    // R2 — tenant-bound session scoping
    {
      const c = await asApp(`app.session_id=${sA.token}`); await c.connect();
      try {
        const own = await c.query(`SELECT count(*)::int AS n FROM "Order" WHERE "tenantId"=$1`, [T.A]);
        const other = await c.query(`SELECT count(*)::int AS n FROM "Order" WHERE "tenantId"=$1`, [T.B]);
        check('R2-session-sees-own-tenant-rows', own.rows[0].n === 1, own.rows[0]);
        check('R2-other-tenant-rows-invisible', other.rows[0].n === 0, other.rows[0]);
      } finally { await c.end(); }
    }
    // R3 — cross-tenant mutation affects zero rows
    {
      const c = await asApp(`app.session_id=${sA.token}`); await c.connect();
      try {
        const u = await c.query(`UPDATE "Order" SET "status"='CANCELLED' WHERE "tenantId"=$1`, [T.B]);
        const d = await c.query(`DELETE FROM "Order" WHERE "tenantId"=$1`, [T.B]);
        check('R3-cross-tenant-update-zero-rows', u.rowCount === 0, { rowCount: u.rowCount });
        check('R3-cross-tenant-delete-zero-rows', d.rowCount === 0, { rowCount: d.rowCount });
      } finally { await c.end(); }
    }
    // R4 — NumberLedger INSERT denied to sanad_app
    {
      const c = await asApp(`app.session_id=${sA.token}`); await c.connect();
      let denied = '';
      try {
        await c.query(
          `INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","source")
           VALUES ('rls-probe','order',$1,0,'SO-RLS-A1',$1,'APP')`, [T.A]);
      } catch (e) { denied = String(e.message).split('\n')[0]; }
      check('R4-ledger-insert-denied-to-app', denied.length > 0, denied || 'INSERT SUCCEEDED (BAD)');
      await c.end();
    }
    // R5 — no session => deny
    {
      const c = await asApp(); await c.connect();
      try {
        const r = await c.query(`SELECT count(*)::int AS n FROM "Order"`);
        check('R5-no-session-denies-all-rows', r.rows[0].n === 0, r.rows[0]);
      } finally { await c.end(); }
    }
    // R6 — forged app.tenant_id WITHOUT a session => deny (fail-closed)
    {
      const c = await asApp(`app.tenant_id=${T.A}`); await c.connect();
      try {
        const r = await c.query(`SELECT count(*)::int AS n FROM "Order"`);
        check('R6-forged-tenant-id-without-session-denied', r.rows[0].n === 0, r.rows[0]);
      } finally { await c.end(); }
    }
    // R7 — PLATFORM_ADMIN session resolves to '*'
    {
      const c = await asApp(`app.session_id=${sP.token}`); await c.connect();
      try {
        const r = await c.query(`SELECT count(DISTINCT "tenantId")::int AS n FROM "Order"`);
        // the seeded demo tenant is present too — the platform scope must see
        // AT LEAST both probe tenants (cross-tenant visibility)
        check('R7-platform-admin-sees-across-tenants', r.rows[0].n >= 2, r.rows[0]);
      } finally { await c.end(); }
    }
    // cleanup probe rows (admin; users/sessions cascade-cleaned with tenants? no — explicit)
    await admin.query(`DELETE FROM "Session" WHERE "userId" IN ($1,$2,$3)`, [U.A.id, U.B.id, U.P.id]);
    await admin.query(`DELETE FROM "User" WHERE id IN ($1,$2,$3)`, [U.A.id, U.B.id, U.P.id]);
    await admin.query(`DELETE FROM "Order" WHERE "tenantId" IN ($1,$2)`, [T.A, T.B]);
    await admin.query(`DELETE FROM "Tenant" WHERE id IN ($1,$2)`, [T.A, T.B]);
  } finally {
    await admin.end();
  }
  const file = path.join(OUT, 'rls-proof.json');
  writeFileSync(file, JSON.stringify({ run: 'RLS-PROOF', db: DB, startedUtc, finishedUtc: new Date().toISOString(), checks }, null, 2));
  console.log(`RAW EVIDENCE: ${file}`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error('RLS-PROOF-FATAL', String(e.stack || e).slice(0, 2000)); process.exit(2); });
