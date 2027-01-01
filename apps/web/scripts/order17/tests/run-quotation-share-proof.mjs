#!/usr/bin/env node
/**
 * ORDER 17-R3 — QUOTATION SHARE PROOF (migration 10 functional proof, DB plane).
 *
 * Proves, against a dedicated disposable database (sanad_r3_share, prepared by
 * prepare-unit-db.mjs with the FULL 10-migration lineage), that the public
 * share-token contract works end-to-end at the SQL plane:
 *   - sanad_store_quotation_payload executes (no 42703 undefined column, no
 *     42501 permission denied — the two defects migration 10 corrects);
 *   - the status gate renders ONLY SENT/VIEWED/ACCEPTED documents;
 *   - wrong/forged tokens never render a document;
 *   - tenant isolation holds in both directions under a shared quoteNo;
 *   - the SENT → VIEWED flip (sanad_store_quotation_mark_viewed) is persisted
 *     and idempotent;
 *   - V1/V2 revisions render independently with their own item sets;
 *   - item order is DETERMINISTIC (id ascending) regardless of insertion order;
 *   - item counts match storage; zero-item documents render items [].
 *
 * Every function call runs through the APPLICATION identity (sanad_app) — the
 * same EXECUTE grant the /quote/[number] page uses — never as the administrator.
 * Fixtures are installed by the Test-Administration identity (superuser, local
 * disposable database only). Nothing here ever touches a cloud database.
 *
 * Usage: node scripts/order17/tests/run-quotation-share-proof.mjs [--db sanad_r3_share] [--out dir]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { appClient, adminClient } from './harness-core.mjs';

const DB = (() => {
  const i = process.argv.indexOf('--db');
  const v = i >= 0 ? process.argv[i + 1] : undefined;
  if (v && !/^[a-z0-9_]+$/.test(v)) throw new Error('bad --db name');
  return v ?? 'sanad_r3_share';
})();
const OUT = argVal('--out', path.resolve(import.meta.dirname, '..', '..', '..', '..', '..', 'download', 'ORDER17-EVIDENCE'));
function argVal(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}

const results = [];
function record(id, name, pass, detail) {
  results.push({ id, name, verdict: pass ? 'PASS' : 'FAIL', detail: detail ?? {} });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${id} — ${name}`);
}
function summary() {
  return { passed: results.filter((r) => r.verdict === 'PASS').length, failed: results.filter((r) => r.verdict === 'FAIL').length };
}

(async () => {
  const app = await appClient(DB);   // sanad_app — the application plane
  const adm = await adminClient(DB); // Test-Administration (fixture installation)
  try {
    console.log('• target database: ' + DB);
    // ------------------------------------------------------------------
    // Fixture installation (Test-Administration identity, disposable DB).
    // The seeded tree provides tenant A (slug snad-demo) with QT-2080 SENT,
    // QT-2081 DRAFT, QT-2082 ACCEPTED, QT-2083 SENT and real products.
    // ------------------------------------------------------------------
    const tenantA = (await adm.query(`SELECT id, slug FROM "Tenant" WHERE slug = 'snad-demo' LIMIT 1`)).rows[0];
    if (!tenantA) throw new Error('seeded tenant snad-demo not found — prepare-unit-db must run first');
    const product = (await adm.query(`SELECT id FROM "Product" WHERE "tenantId" = $1 ORDER BY "createdAt" LIMIT 1`, [tenantA.id])).rows[0];
    if (!product) throw new Error('no seeded product found');

    const q = (no) => adm.query(`SELECT id, "quoteNo", version, status, "shareToken" FROM "Quotation" WHERE "tenantId" = $1 AND "quoteNo" = $2 AND version = 1`, [tenantA.id, no]);

    // tenant A documents: ensure share tokens + the exact statuses the proof needs
    const qt2080 = (await q('QT-2080')).rows[0]; // seeded SENT
    const qt2081 = (await q('QT-2081')).rows[0]; // seeded DRAFT
    const qt2082 = (await q('QT-2082')).rows[0]; // seeded ACCEPTED
    if (!qt2080 || !qt2081 || !qt2082) throw new Error('seeded quotations QT-2080/81/82 not found');
    const TOKEN_A = 'r3qvtok-a080f0000000000000000000000000a1';
    const TOKEN_D = 'r3qvtok-b0d81f000000000000000000000000d2';
    const TOKEN_C = 'r3qvtok-c082f0000000000000000000000000c3';
    const TOKEN_B = 'r3qvtok-d080f0000000000000000000000000b4';
    const TOKEN_V2 = 'r3qvtok-e080f0000000000000000000000000e5';
    const TOKEN_EMPTY = 'r3qvtok-f090f0000000000000000000000000f6';
    await adm.query(`UPDATE "Quotation" SET "shareToken" = $2, status = 'SENT' WHERE id = $1`, [qt2080.id, TOKEN_A]);
    await adm.query(`UPDATE "Quotation" SET "shareToken" = $2 WHERE id = $1 AND status = 'DRAFT'`, [qt2081.id, TOKEN_D]);
    await adm.query(`UPDATE "Quotation" SET "shareToken" = $2 WHERE id = $1 AND status = 'ACCEPTED'`, [qt2082.id, TOKEN_C]);

    // negative states that the seed does not provide: REJECTED + EXPIRED
    await adm.query(`INSERT INTO "Quotation" ("id","tenantId","quoteNo","version","status","shareToken","currency","subtotal","discount","shippingCost","trainingCost","tax","total")
      VALUES ('r3qv-rej', $1, 'QT-2084', 1, 'REJECTED', $2, 'SAR', 0, 0, 0, 0, 0, 0)`, [tenantA.id, 'r3qvtok-g084f0000000000000000000000000g7']);
    await adm.query(`INSERT INTO "Quotation" ("id","tenantId","quoteNo","version","status","shareToken","currency","subtotal","discount","shippingCost","trainingCost","tax","total")
      VALUES ('r3qv-exp', $1, 'QT-2085', 1, 'EXPIRED', $2, 'SAR', 0, 0, 0, 0, 0, 0)`, [tenantA.id, 'r3qvtok-h085f0000000000000000000000000h8']);

    // tenant B: same quoteNo QT-2080, own tenant, own token (isolation pair)
    const tenantB = (await adm.query(`
      INSERT INTO "Tenant" ("id","slug","name","status","plan","storefrontEnabled","createdAt")
      VALUES ('r3qv-tenb-tenant','r3qv-tenb','Tenant B','ACTIVE','STARTER',false, clock_timestamp())
      ON CONFLICT ("slug") DO UPDATE SET name = EXCLUDED.name
      RETURNING id`)).rows[0];
    await adm.query(`INSERT INTO "Quotation" ("id","tenantId","quoteNo","version","status","shareToken","currency","subtotal","discount","shippingCost","trainingCost","tax","total")
      VALUES ('r3qv-tenb', $1, 'QT-2080', 1, 'SENT', $2, 'SAR', 0, 0, 0, 0, 0, 0)`, [tenantB.id, TOKEN_B]);

    // V2 revision of QT-2080: 5 items inserted in REVERSE id order to prove the
    // deterministic (id-ascending) payload order regardless of insertion order
    await adm.query(`INSERT INTO "Quotation" ("id","tenantId","quoteNo","version","rootId","status","shareToken","currency","subtotal","discount","shippingCost","trainingCost","tax","total")
      VALUES ('r3qv-v2', $1, 'QT-2080', 2, $2, 'SENT', $3, 'SAR', 0, 0, 0, 0, 0, 0)`, [tenantA.id, qt2080.id, TOKEN_V2]);
    const ITEM_IDS = ['r3qv-item-a', 'r3qv-item-b', 'r3qv-item-c', 'r3qv-item-d', 'r3qv-item-e'];
    for (const id of [...ITEM_IDS].reverse()) { // insertion order: e, d, c, b, a
      await adm.query(`INSERT INTO "QuotationItem" ("id","quotationId","productId","qty","unitPrice","nameAr","nameEn","sku","discount","trainingPrice")
        VALUES ($1, $2, $3, 1, 100, 'بند فحص', 'Proof item', 'R3-QV', 0, 0)`, [id, 'r3qv-v2', product.id]);
    }

    // zero-item SENT document
    await adm.query(`INSERT INTO "Quotation" ("id","tenantId","quoteNo","version","status","shareToken","currency","subtotal","discount","shippingCost","trainingCost","tax","total")
      VALUES ('r3qv-empty', $1, 'QT-2090', 1, 'SENT', $2, 'SAR', 0, 0, 0, 0, 0, 0)`, [tenantA.id, TOKEN_EMPTY]);
    console.log('• fixtures installed (tokens, negative states, V2 revision, cross-tenant doc, empty doc)');

    // ------------------------------------------------------------------
    // The proof — every call through the APPLICATION identity (sanad_app)
    // ------------------------------------------------------------------
    const payload = async (number, token) => {
      try {
        const r = await app.query(`SELECT sanad_store_quotation_payload($1::text, $2::text) AS payload`, [number, token]);
        return { payload: r.rows[0].payload, err: null };
      } catch (e) {
        return { payload: undefined, err: String(e.message).slice(0, 200) };
      }
    };

    // R3-QV-01 — SENT share payload renders (function executes — no 42703/42501)
    {
      const { payload: p, err } = await payload('QT-2080', TOKEN_A);
      record('R3-QV-01', 'SENT share payload renders (function executes — no 42703)', !!p && p.status === 'SENT' && !err, { status: p?.status ?? null, err });
    }
    // R3-QV-02 — wrong token returns NULL (no document)
    {
      const { payload: p } = await payload('QT-2080', 'r3qvtok-wrong0000000000000000000000ff');
      record('R3-QV-02', 'wrong token returns NULL (no document)', p === null, { got: JSON.stringify(p) });
    }
    // R3-QV-03 — DRAFT / REJECTED / EXPIRED with a VALID token return NULL (status gate)
    {
      const d = await payload('QT-2081', TOKEN_D);
      record('R3-QV-03.DRAFT', 'DRAFT with a valid token returns NULL (status gate)', d.payload === null, { got: JSON.stringify(d.payload) });
      const rj = await payload('QT-2084', 'r3qvtok-g084f0000000000000000000000000g7');
      record('R3-QV-03.REJECTED', 'REJECTED with a valid token returns NULL (status gate)', rj.payload === null, { got: JSON.stringify(rj.payload) });
      const ex = await payload('QT-2085', 'r3qvtok-h085f0000000000000000000000000h8');
      record('R3-QV-03.EXPIRED', 'EXPIRED with a valid token returns NULL (status gate)', ex.payload === null, { got: JSON.stringify(ex.payload) });
    }
    // R3-QV-04 — ACCEPTED share payload renders
    {
      const { payload: p } = await payload('QT-2082', TOKEN_C);
      record('R3-QV-04', 'ACCEPTED share payload renders', !!p && p.status === 'ACCEPTED', { status: p?.status ?? null });
    }
    // R3-QV-05 — tenant isolation under a shared quoteNo
    {
      const a = await payload('QT-2080', TOKEN_A);
      record('R3-QV-05.a', "tenant A's token opens exactly tenant A's QT-2080 V1", a.payload?.id === qt2080.id, { got: a.payload?.id ?? null, expected: qt2080.id });
      const b = await payload('QT-2080', TOKEN_B);
      record('R3-QV-05.b', "tenant B's token opens tenant B's own QT-2080 (never A's row)", b.payload?.id === 'r3qv-tenb', { got: b.payload?.id ?? null });
      const c = await payload('QT-2082', TOKEN_B);
      record('R3-QV-05.c', "tenant B's token cannot open tenant A's other document (QT-2082)", c.payload === null, {});
      const d = await payload('QT-2080', 'r3qvtok-forged0000000000000000000000ff');
      record('R3-QV-05.d', 'a random valid-format token opens NOTHING under a shared quoteNo', d.payload === null, {});
    }
    // R3-QV-06 — SENT → VIEWED flip persisted, idempotent, payload reflects VIEWED
    {
      const f1 = await app.query(`SELECT sanad_store_quotation_mark_viewed($1::text, $2::text) AS viewed`, ['QT-2080', TOKEN_A]);
      const first = f1.rows[0].viewed === true;
      const f2 = await app.query(`SELECT sanad_store_quotation_mark_viewed($1::text, $2::text) AS viewed`, ['QT-2080', TOKEN_A]);
      const second = f2.rows[0].viewed === false;
      const { payload: p } = await payload('QT-2080', TOKEN_A);
      record('R3-QV-06', 'SENT → VIEWED flip persisted (viewedAt set), second call idempotent-false, payload status VIEWED',
        first && second && p?.status === 'VIEWED' && !!p?.viewedAt, { first, second, status: p?.status ?? null, viewedAt: !!p?.viewedAt });
    }
    // R3-QV-07 — V1 and V2 render independently
    {
      const v1 = await payload('QT-2080', TOKEN_A);
      const v2 = await payload('QT-2080', TOKEN_V2);
      record('R3-QV-07', 'V1 and V2 both render independently; V2 has version=2, own item set; V1 keeps version=1',
        v1.payload?.version === 1 && v2.payload?.version === 2 && (v2.payload?.items?.length ?? 0) === 5,
        { v1: v1.payload?.version ?? null, v2: v2.payload?.version ?? null, v2items: v2.payload?.items?.length ?? 0, stored: 5 });
    }
    // R3-QV-08 — item order deterministic (id ascending) regardless of insertion order
    {
      const v2 = await payload('QT-2080', TOKEN_V2);
      const got = (v2.payload?.items ?? []).map((i) => i.id);
      record('R3-QV-08', 'item order is deterministic (id ascending) regardless of insertion order',
        JSON.stringify(got) === JSON.stringify(ITEM_IDS), { got, expected: ITEM_IDS, insertionOrder: [...ITEM_IDS].reverse() });
    }
    // R3-QV-09 — payload item count equals stored item count
    {
      const stored = (await adm.query(`SELECT count(*)::int AS n FROM "QuotationItem" WHERE "quotationId" = 'r3qv-v2'`)).rows[0].n;
      const v2 = await payload('QT-2080', TOKEN_V2);
      record('R3-QV-09', 'payload item count equals stored item count (V2: 5)', v2.payload?.items?.length === stored, { payload: v2.payload?.items?.length ?? null, stored });
    }
    // R3-QV-10 — zero-item quotation renders with items []
    {
      const e = await payload('QT-2090', TOKEN_EMPTY);
      record('R3-QV-10', 'zero-item quotation renders with items []', Array.isArray(e.payload?.items) && e.payload.items.length === 0, { items: e.payload?.items ?? null });
    }
  } finally {
    await app.end().catch(() => {});
    await adm.end().catch(() => {});
  }

  const s = summary();
  console.log(`\nSUMMARY: ${s.passed} PASS / ${s.failed} FAIL`);
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `quotation-share-proof-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify({
    proof: 'ORDER17-R3-QUOTATION-SHARE-VIEW', db: DB, atUtc: new Date().toISOString(),
    passed: s.passed, failed: s.failed, results,
  }, null, 2));
  console.log('EVIDENCE:', file);
  process.exit(s.failed ? 1 : 0);
})().catch((e) => { console.error('SHARE-PROOF-FATAL', String(e.stack || e).slice(0, 2000)); process.exit(2); });
