#!/usr/bin/env node
/**
 * ORDER 17 §1 — CORRECTED FIXTURE (owner-certified restored-backup state).
 *
 * Replaces the earlier fixture whose "unparseable legacy trace" did not match
 * the actual evidence extracted from the backup restored on the owner's
 * machine. This fixture reproduces the certified state EXACTLY:
 *
 *   ORDER      18 rows  SO-1040..SO-1057  seq 0..17   counter=18  invalid=0 gaps=0
 *   INVOICE     8 rows  INV-3090..INV-3097 seq 0..7    counter=8   invalid=0 gaps=0
 *   TICKET      4 rows  TK-5010..TK-5013   seq 0..3    counter=4   invalid=0 gaps=0
 *   QUOTATION   6 rows / 5 distinct numbers  QT-2080..QT-2084 seq 0..4 counter=6
 *               QT-2084: V1=ORIGINAL (rootId NULL), V2=VALID_REVISION
 *               (rootId -> V1.id, same tenant, same number)
 *   QUOTE REQUEST 3 records SN-Q-2025-000001..000003, HWM=3, status=VERIFIED
 *
 * Method (faithful to what the real restored backup lived through): raw
 * restored content (tenant + documents + runtime counters) is inserted, then
 * the REAL migration backfill `rf2_backfill_scopes()` derives the ledger and
 * the scope states — the same code path the actual database experienced.
 *
 * Every invariant above is asserted; any mismatch aborts loudly (fail-closed).
 * The negative-test state (unparseable legacy etc.) lives in a SEPARATE tenant
 * built by negative-backup.mjs — never mixed with this certified state.
 */
import { createHash } from 'node:crypto';

export const MAIN_TENANT = { id: 'tn17main0000000000000000', slug: 'order17-main', name: 'ORDER 17 Certified Fixture' };
export const NEG_TENANT = { id: 'tn17negative00000000000', slug: 'order17-negative', name: 'ORDER 17 Negative Fixture' };

export const SPEC = {
  order:    { offset: 1040, from: 1040, to: 1057, rows: 18, distinct: 18, counter: 18 },
  invoice:  { offset: 3090, from: 3090, to: 3097, rows: 8,  distinct: 8,  counter: 8 },
  ticket:   { offset: 5010, from: 5010, to: 5013, rows: 4,  distinct: 4,  counter: 4 },
  quote:    { offset: 2080, from: 2080, to: 2084, rows: 6,  distinct: 5,  counter: 6 },
  quoteRequestYear: '2025',
  quoteRequestRows: 3,
};

function pad(n) { return String(n).padStart(4, '0'); }

/**
 * Builds the certified restored-backup state on the given admin client.
 * Assumes the 8 migrations are already applied (7 historical + settlement
 * function) and the database is otherwise empty of fixture tenants.
 */
export async function buildRestoredBackup(admin) {
  await admin.query(
    `INSERT INTO "Tenant" ("id","name","slug","createdAt") VALUES ($1,$2,$3,$4)`,
    [MAIN_TENANT.id, MAIN_TENANT.name, MAIN_TENANT.slug, '2025-12-01T00:00:00Z'],
  );

  // ORDER — 18 rows, SO-1040..SO-1057
  for (let i = 0; i <= 17; i++) {
    await admin.query(
      `INSERT INTO "Order" ("id","tenantId","orderNo","status","paymentsMode") VALUES ($1,$2,$3,'CONFIRMED','OFF')`,
      [`fxord${pad(i)}`, MAIN_TENANT.id, `SO-${SPEC.order.from + i}`],
    );
  }
  // INVOICE — 8 rows, INV-3090..INV-3097
  for (let i = 0; i <= 7; i++) {
    await admin.query(
      `INSERT INTO "Invoice" ("id","tenantId","invoiceNo") VALUES ($1,$2,$3)`,
      [`fxinv${pad(i)}`, MAIN_TENANT.id, `INV-${SPEC.invoice.from + i}`],
    );
  }
  // TICKET — 4 rows, TK-5010..TK-5013
  for (let i = 0; i <= 3; i++) {
    await admin.query(
      `INSERT INTO "Ticket" ("id","tenantId","ticketNo","subject","body") VALUES ($1,$2,$3,$4,$5)`,
      [`fxtkt${pad(i)}`, MAIN_TENANT.id, `TK-${SPEC.ticket.from + i}`, 'Fixture ticket', 'Restored-backup fixture row'],
    );
  }
  // QUOTATION — 6 rows / 5 distinct numbers; QT-2084 V1 ORIGINAL + V2 VALID_REVISION
  for (let i = 0; i <= 3; i++) {
    await admin.query(
      `INSERT INTO "Quotation" ("id","tenantId","quoteNo","version","rootId","status") VALUES ($1,$2,$3,1,NULL,'APPROVED')`,
      [`fxqt${pad(i)}`, MAIN_TENANT.id, `QT-${SPEC.quote.from + i}`],
    );
  }
  const v1 = 'fxqt0004';
  await admin.query(
    `INSERT INTO "Quotation" ("id","tenantId","quoteNo","version","rootId","status") VALUES ($1,$2,'QT-2084',1,NULL,'ACCEPTED')`,
    [v1, MAIN_TENANT.id],
  );
  await admin.query(
    `INSERT INTO "Quotation" ("id","tenantId","quoteNo","version","rootId","status") VALUES ($1,$2,'QT-2084',2,$3,'DRAFT')`,
    ['fxqt0005', MAIN_TENANT.id, v1], // V2 = VALID_REVISION → rootId references V1.id
  );
  // QUOTE REQUEST — 3 records (global SN-Q scope for year 2025)
  for (let i = 1; i <= 3; i++) {
    await admin.query(
      `INSERT INTO "QuoteRequest" ("id","tenantId","requestId","name","payload") VALUES ($1,$2,$3,$4,$5)`,
      [`fxqr${pad(i)}`, MAIN_TENANT.id, `SN-Q-2025-${String(i).padStart(6, '0')}`, 'Fixture requester', '{}'],
    );
  }
  // Runtime counters as recovered from the backup (upper bounds)
  const counters = [
    ['order', SPEC.order.counter], ['quote', SPEC.quote.counter],
    ['invoice', SPEC.invoice.counter], ['ticket', SPEC.ticket.counter],
    ['quoteRequest:2025', SPEC.quoteRequestRows],
  ];
  for (const [kind, cur] of counters) {
    await admin.query(
      `INSERT INTO "DocCounter" ("id","tenantId","counter","current") VALUES ($1,$2,$3,$4)`,
      [`fxdc_${kind.replace(':', '_')}`, MAIN_TENANT.id, kind, cur],
    );
  }
  // The REAL migration backfill — the exact path the restored backup experienced
  await admin.query(`SELECT rf2_backfill_scopes()`);
  return { tenant: MAIN_TENANT };
}

/**
 * Asserts the certified state table (ORDER 17 §1) against the live database.
 * Returns the raw evidence object (also used as the B13 before-snapshot).
 */
export async function assertCertifiedState(admin, opts = {}) {
  const failures = [];
  const kinds = [
    ['order', 'Order', 'orderNo', 'SO'], ['invoice', 'Invoice', 'invoiceNo', 'INV'],
    ['ticket', 'Ticket', 'ticketNo', 'TK'], ['quote', 'Quotation', 'quoteNo', 'QT'],
  ];
  const evidence = { scopes: {}, fixture: 'ORDER17-CERTIFIED-RESTORED-BACKUP' };

  for (const [kind, tbl, col, pref] of kinds) {
    const q = await admin.query(
      `SELECT "${col}" AS no FROM "${tbl}" WHERE "tenantId" = $1 ORDER BY "${col}"`,
      [MAIN_TENANT.id],
    );
    const rows = q.rows.map((r) => r.no);
    const conforming = rows.filter((n) => new RegExp(`^${pref}-[0-9]+$`).test(n));
    const invalidFormat = rows.length - conforming.length;
    const seqs = conforming.map((n) => Number(n.slice(pref.length + 1)) - SPEC[kind].offset).sort((a, b) => a - b);
    const distinctSeqs = [...new Set(seqs)];
    const missing = [];
    for (let s = 0; s <= Math.max(...seqs, -1); s++) if (!seqs.includes(s)) missing.push(s);
    const counterRow = await admin.query(
      `SELECT "current" FROM "DocCounter" WHERE "tenantId" = $1 AND counter = $2`, [MAIN_TENANT.id, kind]);
    const state = await admin.query(
      `SELECT status, hwm, reason FROM "NumberScopeState" WHERE kind = $1 AND scope = $2`, [kind, MAIN_TENANT.id]);
    const ledger = await admin.query(
      `SELECT count(*)::int AS n, max(seq) AS hwm FROM "NumberLedger" WHERE kind = $1 AND scope = $2`, [kind, MAIN_TENANT.id]);

    const obs = {
      rows: rows.length, distinct: distinctSeqs.length, invalid_format: invalidFormat,
      gaps: missing.length, counter: counterRow.rows[0]?.current ?? null,
      min_seq: seqs.length ? seqs[0] : null, max_seq: seqs.length ? seqs[seqs.length - 1] : null,
      state_status: state.rows[0]?.status ?? null, state_reason: state.rows[0]?.reason ?? null,
      state_hwm: state.rows[0]?.hwm ?? null, ledger_rows: ledger.rows[0].n, ledger_hwm: ledger.rows[0].hwm,
      first: conforming[0] ?? null, last: conforming[conforming.length - 1] ?? null,
    };
    evidence.scopes[kind] = obs;

    const spec = SPEC[kind];
    const expect = {
      rows: spec.rows, distinct: spec.distinct, invalid_format: 0, gaps: 0, counter: spec.counter,
      min_seq: 0, max_seq: spec.to - spec.offset,
    };
    for (const [k, v] of Object.entries(expect)) {
      if (obs[k] !== v) failures.push(`${kind}.${k}: expected ${v}, got ${obs[k]}`);
    }
    if (obs.first !== `${pref}-${spec.from}`) failures.push(`${kind}.first: expected ${pref}-${spec.from}, got ${obs.first}`);
    if (obs.last !== `${pref}-${spec.to}`) failures.push(`${kind}.last: expected ${pref}-${spec.to}, got ${obs.last}`);
    if (kind === 'quote') {
      const v = await admin.query(
        `SELECT version, "rootId" FROM "Quotation" WHERE "tenantId"=$1 AND "quoteNo"='QT-2084' ORDER BY version`,
        [MAIN_TENANT.id]);
      if (v.rows.length !== 2) failures.push(`quote.QT-2084: expected 2 rows (V1+V2), got ${v.rows.length}`);
      if (v.rows[0]?.version !== 1 || v.rows[0]?.rootId !== null) failures.push(`quote.QT-2084.V1: expected version=1 rootId=NULL (ORIGINAL), got ${JSON.stringify(v.rows[0])}`);
      if (v.rows[1]?.version !== 2 || v.rows[1]?.rootId !== 'fxqt0004') failures.push(`quote.QT-2084.V2: expected version=2 rootId=V1.id (VALID_REVISION), got ${JSON.stringify(v.rows[1])}`);
    }
    // post-backfill state: doc scopes UNVERIFIED (counter above evidence)
    if (obs.state_status !== 'UNVERIFIED' || obs.state_reason !== 'DOC_COUNTER_ABOVE_EVIDENCE') {
      failures.push(`${kind}.state: expected UNVERIFIED/DOC_COUNTER_ABOVE_EVIDENCE, got ${obs.state_status}/${obs.state_reason}`);
    }
    if (obs.state_hwm !== spec.to - spec.offset) failures.push(`${kind}.state_hwm: expected ${spec.to - spec.offset}, got ${obs.state_hwm}`);
  }

  // QUOTE REQUEST — 3 records, HWM=3, VERIFIED
  const qr = await admin.query(`SELECT count(*)::int AS n FROM "QuoteRequest" WHERE "requestId" LIKE 'SN-Q-2025-%'`);
  const qrCounter = await admin.query(
    `SELECT "current" FROM "DocCounter" WHERE "tenantId"=$1 AND counter='quoteRequest:2025'`, [MAIN_TENANT.id]);
  const qrState = await admin.query(
    `SELECT status, hwm, reason FROM "NumberScopeState" WHERE kind='quoteRequest' AND scope='2025'`);
  const qrLedger = await admin.query(
    `SELECT count(*)::int AS n, max(seq) AS hwm FROM "NumberLedger" WHERE kind='quoteRequest' AND scope='2025'`);
  evidence.scopes.quoteRequest = {
    rows: qr.rows[0].n, counter: qrCounter.rows[0]?.current ?? null,
    state_status: qrState.rows[0]?.status ?? null, state_hwm: qrState.rows[0]?.hwm ?? null,
    ledger_rows: qrLedger.rows[0].n, ledger_hwm: qrLedger.rows[0].hwm,
  };
  if (qr.rows[0].n !== 3) failures.push(`quoteRequest.rows: expected 3, got ${qr.rows[0].n}`);
  if (qrState.rows[0]?.status !== 'VERIFIED' || qrState.rows[0]?.hwm !== 3) {
    failures.push(`quoteRequest.state: expected VERIFIED hwm=3, got ${JSON.stringify(qrState.rows[0])}`);
  }
  if (qrLedger.rows[0].n !== 3 || Number(qrLedger.rows[0].hwm) !== 3) {
    failures.push(`quoteRequest.ledger: expected 3 rows hwm=3, got ${qrLedger.rows[0].n}/${qrLedger.rows[0].hwm}`);
  }

  evidence.documentFingerprint = await documentFingerprint(admin);
  evidence.ledgerFingerprint = await ledgerFingerprint(admin);
  evidence.stateFingerprint = await stateFingerprint(admin);

  if (!opts.skipInvariantCheck && failures.length) {
    const err = new Error('CERTIFIED-STATE MISMATCH (ORDER 17 §1):\n  - ' + failures.join('\n  - '));
    err.failures = failures;
    err.evidence = evidence;
    throw err;
  }
  return evidence;
}

/** SHA-256 over the canonical JSON of every fixture document row (B5/B13). */
export async function documentFingerprint(admin) {
  const q = await admin.query(`
    SELECT 'order' AS kind, id, "tenantId", "orderNo" AS no, 1 AS version, NULL::text AS "rootId", status FROM "Order"
    UNION ALL SELECT 'invoice', id, "tenantId", "invoiceNo", 1, NULL, status FROM "Invoice"
    UNION ALL SELECT 'ticket', id, "tenantId", "ticketNo", 1, NULL, status FROM "Ticket"
    UNION ALL SELECT 'quote', id, "tenantId", "quoteNo", version, "rootId", status FROM "Quotation"
    UNION ALL SELECT 'quoteRequest', id, "tenantId", "requestId", 1, NULL, status FROM "QuoteRequest"
    ORDER BY kind, no, version`);
  return sha256(JSON.stringify(q.rows));
}

/** SHA-256 over the canonical JSON of the append-only ledger (mutability probe). */
export async function ledgerFingerprint(admin) {
  const q = await admin.query(
    `SELECT kind, scope, seq, number, source FROM "NumberLedger" ORDER BY kind, scope, seq`);
  return sha256(JSON.stringify(q.rows));
}

/** SHA-256 over the canonical JSON of the scope states. */
export async function stateFingerprint(admin) {
  const q = await admin.query(
    `SELECT kind, scope, status, hwm, reason, "reconciledBy" FROM "NumberScopeState" ORDER BY kind, scope`);
  return sha256(JSON.stringify(q.rows));
}

function sha256(s) { return createHash('sha256').update(s).digest('hex'); }
