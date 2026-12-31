#!/usr/bin/env node
/**
 * ORDER 17 §1 (last paragraph) — NEGATIVE-TEST STATE, strictly separate.
 *
 * "اختبر الحالات غير القابلة للتحليل بصورة منفصلة ضمن الاختبارات السلبية،
 *  ولا تخلطها مع الحالة الأصلية." — the unparseable-legacy cases live HERE,
 *  on their own tenant, never inside the certified fixture above.
 *
 * Negative tenant scopes (each drives one settlement refusal):
 *   order   — SO-1040..SO-1043 + legacy 'SO-OLD-77' (unparseable) counter=6
 *             → settlement must REFUSE_INVALID_FORMAT and stay UNVERIFIED
 *   invoice — INV-3090, INV-3091, INV-3093 (gap at seq 2) counter=4
 *             → REFUSED_EVIDENCE_GAP
 *   quote   — QT-2080 ×2 both version=1 (no valid revision chain) counter=3
 *             → REFUSED_INVALID_REVISION_CHAIN
 *   ticket  — TK-5010, TK-5011 counter=3, then Test Administration plants a
 *             corrupt ledger row (TK-5010 ↔ seq mismatch) → REFUSED_UNTRUSTED_LEDGER
 *             (the planted row models untrusted evidence; it is created as an
 *              explicit administration action, then asserted as refused)
 */
import { NEG_TENANT } from './restored-backup.mjs';

export async function buildNegativeBackup(admin) {
  await admin.query(
    `INSERT INTO "Tenant" ("id","name","slug","createdAt") VALUES ($1,$2,$3,$4)`,
    [NEG_TENANT.id, NEG_TENANT.name, NEG_TENANT.slug, '2025-12-02T00:00:00Z'],
  );

  // order scope: 4 valid + 1 unparseable legacy row
  for (let i = 0; i <= 3; i++) {
    await admin.query(
      `INSERT INTO "Order" ("id","tenantId","orderNo","status","paymentsMode") VALUES ($1,$2,$3,'CONFIRMED','OFF')`,
      [`nxord${String(i).padStart(4, '0')}`, NEG_TENANT.id, `SO-${1040 + i}`],
    );
  }
  await admin.query(
    `INSERT INTO "Order" ("id","tenantId","orderNo","status","paymentsMode") VALUES ($1,$2,$3,'CONFIRMED','OFF')`,
    ['nxord9000', NEG_TENANT.id, 'SO-OLD-77'],
  );
  // invoice scope: gap at seq 2 (INV-3092 missing)
  for (const no of ['INV-3090', 'INV-3091', 'INV-3093']) {
    await admin.query(
      `INSERT INTO "Invoice" ("id","tenantId","invoiceNo") VALUES ($1,$2,$3)`,
      [`nxinv${no.slice(4)}`, NEG_TENANT.id, no],
    );
  }
  // quote scope: QT-2080 as a BROKEN revision family — V2's rootId points to
  // itself instead of the ORIGINAL (unique constraint forbids two version-1
  // rows, so the negative case is a mis-chained revision)
  await admin.query(
    `INSERT INTO "Quotation" ("id","tenantId","quoteNo","version","rootId","status") VALUES ($1,$2,'QT-2080',1,NULL,'APPROVED')`,
    ['nxqt0001', NEG_TENANT.id],
  );
  await admin.query(
    `INSERT INTO "Quotation" ("id","tenantId","quoteNo","version","rootId","status") VALUES ($1,$2,'QT-2080',2,$1,'SENT')`,
    ['nxqt0002', NEG_TENANT.id], // rootId = its OWN id → invalid chain
  );
  // ticket scope: 2 valid docs
  for (let i = 0; i <= 1; i++) {
    await admin.query(
      `INSERT INTO "Ticket" ("id","tenantId","ticketNo","subject","body") VALUES ($1,$2,$3,$4,$5)`,
      [`nxtkt${String(i).padStart(4, '0')}`, NEG_TENANT.id, `TK-${5010 + i}`, 'negative fixture', 'x'],
    );
  }

  // runtime counters (all above their evidence HWMs)
  const counters = [['order', 6], ['invoice', 4], ['quote', 3], ['ticket', 3]];
  for (const [kind, cur] of counters) {
    await admin.query(
      `INSERT INTO "DocCounter" ("id","tenantId","counter","current") VALUES ($1,$2,$3,$4)`,
      [`nxdc_${kind}`, NEG_TENANT.id, kind, cur],
    );
  }

  await admin.query(`SELECT rf2_backfill_scopes()`);

  // Test Administration plants ONE corrupt ledger row on the ticket scope
  // (models untrusted/corrupt evidence; the settlement must refuse it).
  // seq 99: outside the document range, so no unique collision with the
  // backfilled rows — the corruption is the number/seq disagreement itself.
  await admin.query(
    `INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","source")
     VALUES ('nx-planted-corrupt-row','ticket',$1,99,'TK-9999',$1,'BACKFILL_DOCS')`,
    [NEG_TENANT.id],
  );

  return { tenant: NEG_TENANT };
}
