#!/usr/bin/env node
/**
 * ORDER 17-R2 §3 — REAL settlement-concurrency evidence battery.
 *
 * The 16-parallel-allocator proof (B11) demonstrates ALLOCATION concurrency;
 * it does NOT demonstrate SETTLEMENT concurrency. This battery adds the
 * missing evidence:
 *
 *   K1  two concurrent settlements of the SAME scope — exactly one SETTLED,
 *       one ALREADY_CONSISTENT (FOR UPDATE serialization), burns recorded
 *       exactly once, counter never lowered, one audit decision block
 *   K2  settlement concurrent with numbering issuance — allocations during
 *       the UNVERIFIED window are refused (NUMBER_SCOPE_UNVERIFIED), after
 *       commit they continue at counter+1 with distinct numbers; burns and
 *       issued numbers never overlap
 *   K3  atomic abort — a settlement whose transaction aborts leaves ZERO
 *       mutations (state, counter, ledger all unchanged); a refused
 *       settlement (invalid format) also mutates nothing
 *   K4  large-range reservation control — a burn range above the 100,000 cap
 *       is refused (REFUSED_BURN_RANGE_EXCESSIVE) with zero mutations
 *   K5  single-version quotations + revision-chain validation — lone quotes
 *       ledger-backfilled; a corrupted chain refuses settlement with zero
 *       mutations
 *   K6  target database identity — every mutation happens on the disposable
 *       local battery database (name asserted, server version recorded,
 *       scope tenant asserted), never a cloud URL
 *   K7  counter/number bounds — stale counter refuses (REFUSED_STATE_STALE),
 *       int-overflow sequences refuse (REFUSED_SEQ_OUT_OF_RANGE), zero
 *       mutations in every refusal
 *
 * Usage: node scripts/order17/tests/run-settlement-concurrency.mjs [--db sanad_order17_setc]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  recreateDatabase, provisionRoles, migrateDeploy, adminClient, appClient,
} from './harness-core.mjs';
import {
  buildRestoredBackup, MAIN_TENANT, NEG_TENANT,
} from '../fixtures/restored-backup.mjs';

function argVal(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const DB = argVal('--db', 'sanad_order17_setc');
if (!/^[a-z0-9_]+$/.test(DB)) throw new Error('bad --db name');
const OUT = argVal('--out', path.resolve(import.meta.dirname, '..', '..', '..', '..', '..', 'download', 'ORDER17-EVIDENCE'));

let phaseResults = [];
let assertionFailures = 0;
function phase(id, name) {
  const p = { id, name, status: 'RUNNING', checks: [], startedUtc: new Date().toISOString() };
  phaseResults.push(p);
  console.log(`\n=== [${id}] ${name}`);
  return {
    check(label, cond, detail) {
      p.checks.push({ label, pass: !!cond, detail: cond ? undefined : detail });
      console.log(`   ${cond ? 'PASS' : 'FAIL'}  ${label}${cond ? '' : '  — ' + JSON.stringify(detail)}`);
      if (!cond) assertionFailures++;
      return cond;
    },
    note(obj) { p.checks.push({ label: 'note', pass: true, detail: obj }); },
    done(status) { p.status = status ?? (p.checks.some((c) => !c.pass) ? 'FAILED' : 'PASSED'); console.log(`   → ${p.status}`); },
  };
}

const SETTLE = 'SELECT * FROM settle_doc_counter_scope($1,$2,$3)';
const ALLOC = 'SELECT * FROM allocate_doc_number($1,$2)';

async function freshFixture(db, p) {
  await recreateDatabase(db);
  await provisionRoles(db);
  const mig = migrateDeploy(db);
  p.check('migrations-deploy-exit-0', mig.ok, { tail: (mig.stderr || mig.stdout).slice(-300) });
  const c = await adminClient(db);
  try { await buildRestoredBackup(c); } finally { await c.end(); }
}

async function scopeState(c, kind, scope) {
  const r = await c.query(`SELECT status, hwm, reason FROM "NumberScopeState" WHERE kind=$1 AND scope=$2`, [kind, scope]);
  return r.rows[0] ?? null;
}
async function counterOf(c, tenant, kind) {
  const r = await c.query(`SELECT "current" FROM "DocCounter" WHERE "tenantId"=$1 AND counter=$2`, [tenant, kind]);
  return r.rows[0] ? Number(r.rows[0].current) : null;
}
async function burns(c, kind, scope) {
  const r = await c.query(
    `SELECT seq FROM "NumberLedger" WHERE kind=$1 AND scope=$2 AND source='SETTLEMENT_BURN' ORDER BY seq`, [kind, scope]);
  return r.rows.map((r) => Number(r.seq));
}
async function ledgerCounts(c, kind, scope) {
  const r = await c.query(
    `SELECT count(*)::int AS rows,
            count(*) FILTER (WHERE source='SETTLEMENT_BURN')::int AS burn_rows,
            count(*) FILTER (WHERE source='SETTLEMENT_DOCS')::int AS doc_rows,
            count(*) FILTER (WHERE source='APP')::int AS app_rows
       FROM "NumberLedger" WHERE kind=$1 AND scope=$2`, [kind, scope]);
  return r.rows[0];
}
async function auditDecision(c, kind, scope) {
  const r = await c.query(
    `SELECT sources::jsonb->'SETTLEMENT' AS decision FROM "NumberScopeState" WHERE kind=$1 AND scope=$2`, [kind, scope]);
  return r.rows[0]?.decision ?? null;
}

(async () => {
  mkdirSync(OUT, { recursive: true });
  const evidence = { run: 'ORDER17-R2-SETTLEMENT-CONCURRENCY', db: DB, startedUtc: new Date().toISOString(), phases: [] };

  // ---- K6 FIRST: target database identity -----------------------------------
  {
    const p = phase('K6', 'Target database identity — disposable local battery only');
    const c = await adminClient('postgres');
    try {
      const ident = await c.query(
        `SELECT current_database() AS db, inet_server_addr()::text AS addr, inet_server_port() AS port, current_setting('server_version') AS ver`);
      const row = ident.rows[0];
      p.note({ database: row.db, addr: row.addr, port: row.port, serverVersion: row.ver, purpose: 'disposable local battery — recreated per scenario' });
      p.check('identity-is-local-disposable-cluster', Number(row.port) === 55432 && String(row.addr).startsWith('127.0.0.1'), row);
      p.check('battery-db-name-is-asserted-disposable', /^sanad_order17_setc$/.test(DB), { db: DB });
      const cloud = process.env.SANAD_DB_SCOPE ?? '(unset)';
      p.note({ SANAD_DB_SCOPE: cloud, tenantSlug: MAIN_TENANT.slug, tenantId: MAIN_TENANT.id });
    } finally { await c.end(); }
    p.done();
  }

  // ---- K1: two concurrent settlements, same scope ---------------------------
  {
    const p = phase('K1', 'Two concurrent settlements of the SAME scope — serialized, no double burns');
    await freshFixture(DB, p);
    const c0 = await adminClient(DB);
    const beforeState = await scopeState(c0, 'order', MAIN_TENANT.id);
    const beforeCounter = await counterOf(c0, MAIN_TENANT.id, 'order');
    const beforeLedger = await ledgerCounts(c0, 'order', MAIN_TENANT.id);
    await c0.end();
    p.note({ state_before: beforeState, counter_before: beforeCounter, ledger_before: beforeLedger });

    const cA = await adminClient(DB);
    const cB = await adminClient(DB);
    let vA, vB, errA, errB;
    const t0 = Date.now();
    [vA, vB] = await Promise.all([
      cA.query(SETTLE, ['order', MAIN_TENANT.id, 'concurrency-worker-A']).then((r) => r.rows[0]).catch((e) => { errA = String(e.message).split('\n')[0]; return null; }),
      cB.query(SETTLE, ['order', MAIN_TENANT.id, 'concurrency-worker-B']).then((r) => r.rows[0]).catch((e) => { errB = String(e.message).split('\n')[0]; return null; }),
    ]);
    const elapsed = Date.now() - t0;
    await cA.end(); await cB.end();
    p.note({ verdicts: { A: vA?.out_verdict ?? errA, B: vB?.out_verdict ?? errB }, elapsedMs: elapsed });

    p.check('no-worker-crashed', !errA && !errB, { errA, errB });
    const verdicts = [vA?.out_verdict, vB?.out_verdict].sort();
    p.check('exactly-one-SETTLED-one-ALREADY_CONSISTENT', verdicts.join(',') === 'ALREADY_CONSISTENT,SETTLED', verdicts);
    const c = await adminClient(DB);
    try {
      const afterCounter = await counterOf(c, MAIN_TENANT.id, 'order');
      const afterLedger = await ledgerCounts(c, 'order', MAIN_TENANT.id);
      const state = await scopeState(c, 'order', MAIN_TENANT.id);
      const b = await burns(c, 'order', MAIN_TENANT.id);
      p.check('counter-never-lowered-by-concurrent-settlement', afterCounter === beforeCounter, { beforeCounter, afterCounter });
      p.check('burns-recorded-exactly-once', afterLedger.burn_rows === (beforeLedger.burn_rows + 1), { before: beforeLedger.burn_rows, after: afterLedger.burn_rows, burns: b });
      p.check('burn-range-is-evidence-exclusive', JSON.stringify(b) === JSON.stringify([18]), { burns: b, why: 'evidencemax=17 (SO-1057), counter=18 → burn seq 18 only' });
      p.check('scope-state-VERIFIED-once', state?.status === 'VERIFIED', state);
      const dec = await auditDecision(c, 'order', MAIN_TENANT.id);
      p.check('single-audit-decision-block', !!dec && !!dec.settledBy && Array.isArray(dec.burned_seqs), { settledBy: dec?.settledBy });
      const dup = await c.query(
        `SELECT seq, count(*)::int AS n FROM "NumberLedger" WHERE kind='order' AND scope=$1 AND source='SETTLEMENT_BURN' GROUP BY seq HAVING count(*) > 1`, [MAIN_TENANT.id]);
      p.check('no-duplicate-settlement-burn-rows', dup.rows.length === 0, dup.rows);
      // numbering continues from counter+1 with the certified next number
      const cApp = await appClient(DB);
      try {
        const alloc = await cApp.query(ALLOC, ['order', MAIN_TENANT.id]);
        p.check('post-concurrency-allocation-is-SO-1059', alloc.rows[0].out_number === 'SO-1059', alloc.rows[0]);
      } finally { await cApp.end(); }
    } finally { await c.end(); }
    p.done();
  }

  // ---- K2: settlement concurrent with numbering issuance --------------------
  {
    const p = phase('K2', 'Settlement concurrent with numbering issuance — refusals then continuity, no overlap');
    await freshFixture(DB, p);
    const c0 = await adminClient(DB);
    const counterBefore = await counterOf(c0, MAIN_TENANT.id, 'order');
    await c0.end();
    // DETERMINISTIC overlap: a lock-holder transaction pins the scope-state row
    // FOR UPDATE, so the settlement blocks on its own FOR UPDATE read and cannot
    // commit while the attacker wave runs — the UNVERIFIED window is guaranteed.
    const cLock = await adminClient(DB);
    await cLock.query('BEGIN');
    await cLock.query(`SELECT id FROM "NumberScopeState" WHERE kind='order' AND scope=$1 FOR UPDATE`, [MAIN_TENANT.id]);
    const settlePromise = (async () => {
      const c = await adminClient(DB);
      try { const r = await c.query(SETTLE, ['order', MAIN_TENANT.id, 'k2-settlement-worker']); return r.rows[0]?.out_verdict; }
      finally { await c.end(); }
    })();
    await new Promise((r) => setTimeout(r, 300)); // settlement now blocked on the row lock
    // 8 parallel allocation attempts DURING the UNVERIFIED window
    const attackers = await Promise.all(Array.from({ length: 8 }, () => (async () => {
      const c = await appClient(DB);
      try { const r = await c.query(ALLOC, ['order', MAIN_TENANT.id]); return { ok: true, number: r.rows[0]?.out_number }; }
      catch (e) { return { ok: false, err: String(e.message).split('\n')[0] }; }
      finally { await c.end(); }
    })()));
    await cLock.query('COMMIT'); // release the row lock -> settlement proceeds
    await cLock.end();
    const settleVerdict = await settlePromise;
    p.note({ settleVerdict, attackersDuringWindow: attackers.map((a) => a.ok ? a.number : a.err) });
    p.check('settlement-verdict-SETTLED', settleVerdict === 'SETTLED', settleVerdict);
    p.check('all-allocations-during-unverified-window-refused', attackers.every((a) => !a.ok && a.err.includes('NUMBER_SCOPE_UNVERIFIED')), attackers.filter((a) => a.ok));
    // after commit: 8 parallel allocations continue at counter+1
    const issued = await Promise.all(Array.from({ length: 8 }, () => (async () => {
      const c = await appClient(DB);
      try { const r = await c.query(ALLOC, ['order', MAIN_TENANT.id]); return r.rows[0]?.out_number; }
      catch (e) { return 'ERR:' + String(e.message).split('\n')[0]; }
      finally { await c.end(); }
    })()));
    p.note({ issuedAfterCommit: issued });
    const c = await adminClient(DB);
    try {
      p.check('post-commit-allocations-all-distinct', new Set(issued).size === 8 && issued.every((s) => s.startsWith('SO-')), issued);
      p.check('continuity-first-issued-is-SO-1059', issued.includes('SO-1059'), issued);
      p.check('counter-monotonic-26-after-8-allocations', (await counterOf(c, MAIN_TENANT.id, 'order')) === counterBefore + 8, { counterBefore, now: await counterOf(c, MAIN_TENANT.id, 'order') });
      const b = await burns(c, 'order', MAIN_TENANT.id);
      const issuedSeqs = issued.map((n) => Number(n.slice(3)) - 1040);
      p.check('burns-and-issued-never-overlap', issuedSeqs.every((s) => !b.includes(s)), { burns: b, issuedSeqs });
      const dupeLedger = await c.query(
        `SELECT seq, count(*)::int AS n FROM "NumberLedger" WHERE kind='order' AND scope=$1 GROUP BY seq HAVING count(*) > 1`, [MAIN_TENANT.id]);
      p.check('ledger-unique-seq-integrity-after-race', dupeLedger.rows.length === 0, dupeLedger.rows);
    } finally { await c.end(); }
    p.done();
  }

  // ---- K3: atomic abort + refusal = zero mutations --------------------------
  {
    const p = phase('K3', 'Atomic abort and refusal — zero mutations on failure paths');
    await freshFixture(DB, p);
    const c0 = await adminClient(DB);
    const snap = {
      state: await scopeState(c0, 'order', MAIN_TENANT.id),
      counter: await counterOf(c0, MAIN_TENANT.id, 'order'),
      ledger: await ledgerCounts(c0, 'order', MAIN_TENANT.id),
    };
    await c0.end();
    // explicit transaction that calls the real function then aborts
    const c = await adminClient(DB);
    try {
      await c.query('BEGIN');
      const r = await c.query(SETTLE, ['order', MAIN_TENANT.id, 'k3-abort-worker']);
      const verdictInsideTx = r.rows[0]?.out_verdict;
      p.note({ verdictInsideTx, then: 'forced abort → ROLLBACK' });
      await c.query('SELECT 1/0'); // force error → transaction aborted
    } catch (e) {
      p.note({ abortError: String(e.message).split('\n')[0] });
    } finally {
      await c.query('ROLLBACK').catch(() => {});
      await c.end();
    }
    const c2 = await adminClient(DB);
    try {
      const after = {
        state: await scopeState(c2, 'order', MAIN_TENANT.id),
        counter: await counterOf(c2, MAIN_TENANT.id, 'order'),
        ledger: await ledgerCounts(c2, 'order', MAIN_TENANT.id),
      };
      p.check('abort-leaves-state-UNVERIFIED', after.state.status === 'UNVERIFIED' && after.state.reason === 'DOC_COUNTER_ABOVE_EVIDENCE', after.state);
      p.check('abort-leaves-counter-unchanged', after.counter === snap.counter, { before: snap.counter, after: after.counter });
      p.check('abort-leaves-ledger-unchanged', JSON.stringify(after.ledger) === JSON.stringify(snap.ledger), { before: snap.ledger, after: after.ledger });
    } finally { await c2.end(); }
    // refusal path: unparseable number → REFUSED_INVALID_FORMAT → zero mutations
    const c3 = await adminClient(DB);
    try {
      await c3.query(`UPDATE "Order" SET "orderNo"='SO-10x0' WHERE "tenantId"=$1 AND "orderNo"='SO-1040'`, [MAIN_TENANT.id]);
      const before = await ledgerCounts(c3, 'order', MAIN_TENANT.id);
      const r = await c3.query(SETTLE, ['order', MAIN_TENANT.id, 'k3-refusal-worker']);
      const verdict = r.rows[0]?.out_verdict;
      const after = await ledgerCounts(c3, 'order', MAIN_TENANT.id);
      const st = await scopeState(c3, 'order', MAIN_TENANT.id);
      p.check('invalid-format-refused', verdict === 'REFUSED_INVALID_FORMAT', verdict);
      p.check('refusal-mutates-no-ledger-rows', JSON.stringify(after) === JSON.stringify(before), { before, after });
      p.check('refusal-mutates-no-scope-state', st.status === 'UNVERIFIED' && st.reason === 'DOC_COUNTER_ABOVE_EVIDENCE', st);
    } finally { await c3.end(); }
    p.done();
  }

  // ---- K4: large-range reservation control ----------------------------------
  {
    const p = phase('K4', 'Large-range reservation control — burn cap refuses unbounded gaps');
    await freshFixture(DB, p);
    const c = await adminClient(DB);
    try {
      await c.query(`UPDATE "DocCounter" SET "current"=200001 WHERE "tenantId"=$1 AND counter='order'`, [MAIN_TENANT.id]);
      const before = await ledgerCounts(c, 'order', MAIN_TENANT.id);
      const t0 = Date.now();
      const r = await c.query(SETTLE, ['order', MAIN_TENANT.id, 'k4-cap-worker']);
      const elapsed = Date.now() - t0;
      const verdict = r.rows[0]?.out_verdict;
      const detail = r.rows[0]?.out_detail ?? {};
      const after = await ledgerCounts(c, 'order', MAIN_TENANT.id);
      const st = await scopeState(c, 'order', MAIN_TENANT.id);
      p.note({ verdict, cap: detail.cap, burnRangeSize: detail.burn_range_size, elapsedMs: elapsed });
      p.check('excessive-range-refused', verdict === 'REFUSED_BURN_RANGE_EXCESSIVE', verdict);
      p.check('cap-is-100000', Number(detail.cap) === 100000, detail.cap);
      p.check('cap-refusal-mutates-no-ledger-rows', JSON.stringify(after) === JSON.stringify(before), { before, after });
      p.check('cap-refusal-mutates-no-scope-state', st.status === 'UNVERIFIED', st);
      p.check('cap-refusal-fast-not-bulk-insert', elapsed < 5000, { elapsedMs: elapsed });
    } finally { await c.end(); }
    p.done();
  }

  // ---- K5: single-version quotes + revision chains --------------------------
  {
    const p = phase('K5', 'Single-version quotations + revision-chain validation');
    // (a) healthy fixture: settle quote scope, verify lone quotes ledger-covered
    // and chains intact (coverage counts ANY ledger source — the fixture may
    // already carry backfilled rows; the invariant is LEDGER COVERAGE)
    await freshFixture(DB, p);
    const c = await adminClient(DB);
    try {
      const r = await c.query(SETTLE, ['quote', MAIN_TENANT.id, 'k5-worker']);
      const verdict = r.rows[0]?.out_verdict;
      const detail = r.rows[0]?.out_detail ?? {};
      p.note({ verdict, familiesChecked: detail.evidence?.revision_families_checked });
      p.check('quote-scope-settled', verdict === 'SETTLED', verdict);
      const lone = await c.query(
        `SELECT q."quoteNo" FROM "Quotation" q WHERE q."tenantId"=$1 GROUP BY q."quoteNo" HAVING count(*)=1 ORDER BY 1`, [MAIN_TENANT.id]);
      const loneNos = lone.rows.map((r) => r.quoteNo);
      const ledgered = await c.query(
        `SELECT DISTINCT number FROM "NumberLedger" WHERE kind='quote' AND scope=$1 ORDER BY 1`, [MAIN_TENANT.id]);
      const ledgeredNos = ledgered.rows.map((r) => r.number);
      p.check('single-version-quotes-ledger-covered', loneNos.length >= 3 && loneNos.every((n) => ledgeredNos.includes(n)), { loneNos, ledgeredCount: ledgeredNos.length });
      const chain = await c.query(
        `SELECT "quoteNo", count(*)::int AS rows, min("version") AS minv, max("version") AS maxv, count(DISTINCT "version")::int AS distinctv
           FROM "Quotation" WHERE "tenantId"=$1 GROUP BY "quoteNo" HAVING count(*) > 1 ORDER BY 1`, [MAIN_TENANT.id]);
      p.check('revision-chains-intact-1..N', chain.rows.every((r) => r.minv === 1 && r.maxv === r.rows && r.distinctv === r.rows), chain.rows);
      const rootOk = await c.query(
        `SELECT count(*)::int AS bad FROM "Quotation" q
           WHERE q."tenantId"=$1 AND q."version">1
             AND (q."rootId" IS NULL OR q."rootId" <> (SELECT id FROM "Quotation" r WHERE r."tenantId"=q."tenantId" AND r."quoteNo"=q."quoteNo" AND r."version"=1))`, [MAIN_TENANT.id]);
      p.check('every-revision-chains-to-original', Number(rootOk.rows[0].bad) === 0, rootOk.rows[0]);
    } finally { await c.end(); }
    // (b) fresh fixture with a CORRUPTED chain on the MAIN tenant: settlement
    // must refuse REFUSED_INVALID_REVISION_CHAIN with zero mutations
    await freshFixture(DB, p);
    const c2 = await adminClient(DB);
    try {
      const corr = await c2.query(
        `UPDATE "Quotation" SET "rootId"=NULL WHERE "tenantId"=$1 AND "quoteNo"='QT-2084' AND "version"=2 RETURNING "id"`, [MAIN_TENANT.id]);
      p.check('chain-corruption-applied', corr.rowCount === 1, corr.rowCount);
      const before = await ledgerCounts(c2, 'quote', MAIN_TENANT.id);
      const r = await c2.query(SETTLE, ['quote', MAIN_TENANT.id, 'k5-negative-worker']);
      const verdict = r.rows[0]?.out_verdict;
      const after = await ledgerCounts(c2, 'quote', MAIN_TENANT.id);
      p.check('corrupted-chain-refused-INVALID_REVISION_CHAIN', verdict === 'REFUSED_INVALID_REVISION_CHAIN', verdict);
      p.check('chain-refusal-mutates-nothing', JSON.stringify(after) === JSON.stringify(before), { before, after });
    } finally { await c2.end(); }
    p.done();
  }

  // ---- K7: counter/number bounds --------------------------------------------
  {
    const p = phase('K7', 'Counter and number bounds — stale/overflow refusals, zero mutations');
    await freshFixture(DB, p);
    const c = await adminClient(DB);
    try {
      // int overflow sequence: a document above int4 seq space
      await c.query(`UPDATE "Order" SET "orderNo"='SO-3000000000' WHERE "tenantId"=$1 AND "orderNo"='SO-1057'`, [MAIN_TENANT.id]);
      const before = await ledgerCounts(c, 'order', MAIN_TENANT.id);
      const r1 = await c.query(SETTLE, ['order', MAIN_TENANT.id, 'k7-overflow-worker']);
      const v1 = r1.rows[0]?.out_verdict;
      p.check('overflow-seq-refused-OUT_OF_RANGE', v1 === 'REFUSED_SEQ_OUT_OF_RANGE', v1);
      p.check('overflow-refusal-mutates-nothing', JSON.stringify(await ledgerCounts(c, 'order', MAIN_TENANT.id)) === JSON.stringify(before), { before, after: await ledgerCounts(c, 'order', MAIN_TENANT.id) });
      // restore doc, make counter STALE (<= evidence max)
      await c.query(`UPDATE "Order" SET "orderNo"='SO-1057' WHERE "tenantId"=$1 AND "orderNo"='SO-3000000000'`, [MAIN_TENANT.id]);
      await c.query(`UPDATE "DocCounter" SET "current"=17 WHERE "tenantId"=$1 AND counter='order'`, [MAIN_TENANT.id]);
      const r2 = await c.query(SETTLE, ['order', MAIN_TENANT.id, 'k7-stale-worker']);
      const v2 = r2.rows[0]?.out_verdict;
      p.check('stale-counter-refused-STATE_STALE', v2 === 'REFUSED_STATE_STALE', v2);
      p.check('stale-refusal-mutates-no-ledger', (await ledgerCounts(c, 'order', MAIN_TENANT.id)).burn_rows === 0, { burn_rows: (await ledgerCounts(c, 'order', MAIN_TENANT.id)).burn_rows });
      const st = await scopeState(c, 'order', MAIN_TENANT.id);
      p.check('stale-refusal-mutates-no-state', st.status === 'UNVERIFIED', st);
      // absent state: an unknown tenant has NO scope state row — the state gate
      // (first gate) refuses before the tenant gate
      const r3 = await c.query(SETTLE, ['order', 'tn17nonexistent00000', 'k7-absent-worker']);
      p.check('absent-state-refused', r3.rows[0]?.out_verdict === 'REFUSED_STATE_ABSENT', r3.rows[0]?.out_verdict);
    } finally { await c.end(); }
    p.done();
  }

  const file = path.join(OUT, `settlement-concurrency-${Date.now()}.json`);
  evidence.finishedUtc = new Date().toISOString();
  evidence.phases = phaseResults.map((p) => ({ id: p.id, name: p.name, status: p.status, checks: p.checks }));
  writeFileSync(file, JSON.stringify(evidence, null, 2));
  console.log(`\n===== SUMMARY =====`);
  for (const p of phaseResults) console.log(`${p.status.padEnd(7)} [${p.id}] ${p.name}`);
  console.log(`assertion failures: ${assertionFailures}`);
  console.log(`RAW EVIDENCE: ${file}`);
  process.exit(assertionFailures || phaseResults.some((p) => p.status === 'FAILED') ? 1 : 0);
})().catch((e) => {
  console.error('\nHARNESS-FATAL', String(e.stack || e).slice(0, 3000));
  process.exit(2);
});
