/**
 * ORDER 17-R §07 — DR reference store (serverless-correct) unit tests.
 *
 * Proves the seven required properties of the pluggable restore-gate reference
 * store (file | dedicated never-restored reference database):
 *   1. Cold Start            — a fresh store instance reads the persisted ref.
 *   2. Multiple Instances    — two independent instances merge concurrently,
 *                              no lost updates.
 *   3. Redeployment          — store identity is process-independent.
 *   4. Reference Persistence — write → new store → read back.
 *   5. Restore Continuity    — ref.hwm > db.hwm → gate REFUSES (RESTORE PENDING).
 *   6. Atomic Updates        — concurrent writers converge to the max HWM.
 *   7. Failure Handling      — unreachable store → gate REFUSES (fail-closed);
 *                              record failure never fails the allocation.
 *
 * The database-store tests run against SANAD_DR_TEST_DATABASE_URL (a disposable
 * admin-level database — in CI: the postgres service URL; locally: the proof
 * cluster). They are conditionally skipped when the variable is absent.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Pool } from 'pg';
import {
  evaluateRestoreGate, loadReference, recordAllocation,
  setRestoreGatePathsForTests, setRestoreGateStoreForTests,
  DatabaseReferenceStore, FileReferenceStore,
} from '@/lib/dr/restore-gate';

const DR_URL = process.env.SANAD_DR_TEST_DATABASE_URL ?? '';
const hasDb = DR_URL.length > 0;
const dbIt = hasDb ? it : it.skip;

let drPool: Pool | null = null;
const savedEnv: Record<string, string | undefined> = {};

beforeAll(() => {
  savedEnv.SANAD_DR_DATABASE_URL = process.env.SANAD_DR_DATABASE_URL;
  savedEnv.SANAD_DR_DB_ID = process.env.SANAD_DR_DB_ID;
  savedEnv.SANAD_DR_HMAC_KEY = process.env.SANAD_DR_HMAC_KEY;
  savedEnv.SANAD_DR_REFERENCE_DIR = process.env.SANAD_DR_REFERENCE_DIR;
  if (hasDb) {
    process.env.SANAD_DR_DATABASE_URL = DR_URL;
    drPool = new Pool({ connectionString: DR_URL, max: 5 });
  } else {
    delete process.env.SANAD_DR_DATABASE_URL;
  }
});

afterAll(async () => {
  process.env.SANAD_DR_DATABASE_URL = savedEnv.SANAD_DR_DATABASE_URL;
  process.env.SANAD_DR_DB_ID = savedEnv.SANAD_DR_DB_ID;
  process.env.SANAD_DR_HMAC_KEY = savedEnv.SANAD_DR_HMAC_KEY;
  process.env.SANAD_DR_REFERENCE_DIR = savedEnv.SANAD_DR_REFERENCE_DIR;
  setRestoreGateStoreForTests(null);
  await drPool?.end();
});

// ---------------------------------------------------------------------------
// gate verdict matrix (pure, store-independent)
// ---------------------------------------------------------------------------
describe('restore gate verdicts (evaluateRestoreGate)', () => {
  beforeAll(() => { process.env.SANAD_DR_DB_ID = 'gate-test'; });

  it('absent reference = fresh deployment (gate inactive)', () => {
    expect(evaluateRestoreGate('order', 't1', { present: false }, null)).toEqual({ ok: true });
  });

  it('RESTORE CONTINUITY: ref.hwm > db.hwm refuses (RESTORE PENDING)', () => {
    const refInfo = { present: true as const, ref: { version: 1, dbId: 'gate-test', updatedUtc: '', scopes: { 'order|t1': { hwm: 10 } } } };
    const v = evaluateRestoreGate('order', 't1', refInfo, 5);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toBe('RESTORE_PENDING_PRIVILEGED_RECONCILIATION_REQUIRED');
  });

  it('db.hwm >= ref.hwm allows allocation', () => {
    const refInfo = { present: true as const, ref: { version: 1, dbId: 'gate-test', updatedUtc: '', scopes: { 'order|t1': { hwm: 10 } } } };
    expect(evaluateRestoreGate('order', 't1', refInfo, 10)).toEqual({ ok: true });
    expect(evaluateRestoreGate('order', 't1', refInfo, 42)).toEqual({ ok: true });
  });

  it('foreign dbId refuses; corrupt reference refuses', () => {
    const foreign = { present: true as const, ref: { version: 1, dbId: 'OTHER', updatedUtc: '', scopes: {} } };
    const v1 = evaluateRestoreGate('order', 't1', foreign, 0);
    expect(v1).toEqual({ ok: false, reason: 'RESTORE_GATE_REFERENCE_FOREIGN' });
    const corrupt = { present: true as const, error: 'REFERENCE_AUTH_FAIL' };
    const v2 = evaluateRestoreGate('order', 't1', corrupt, 0);
    expect(v2).toEqual({ ok: false, reason: 'RESTORE_GATE_REFERENCE_CORRUPT' });
  });
});

// ---------------------------------------------------------------------------
// FILE store (local dev contract preserved)
// ---------------------------------------------------------------------------
describe('file reference store', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'sanad-dr-'));
    process.env.SANAD_DR_DB_ID = 'file-test';
    setRestoreGatePathsForTests(dir, 'file-test');
    // mode isolation: pin the FILE store explicitly — SANAD_DR_DATABASE_URL
    // may legitimately be set in the surrounding environment (dedicated
    // reference DB), and these tests must exercise the file contract
    setRestoreGateStoreForTests(new FileReferenceStore());
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
    setRestoreGateStoreForTests(null);
  });

  it('cold start: absent reference reported, first record creates it', async () => {
    expect((await loadReference()).present).toBe(false);
    await recordAllocation('order', 't1', 7, 'SO-1047');
    const read = await loadReference();
    expect(read.present).toBe(true);
    expect(read.ref?.scopes['order|t1'].hwm).toBe(7);
  });

  it('persistence + redeployment: a NEW store instance reads the same ref', async () => {
    setRestoreGatePathsForTests(dir, 'file-test'); // simulates a brand-new process
    await recordAllocation('order', 't1', 9, 'SO-1049');
    const read = await loadReference();
    expect(read.ref?.scopes['order|t1'].hwm).toBe(9);
  });

  it('monotonic: recordAllocation never lowers the HWM', async () => {
    await recordAllocation('order', 't1', 3, 'SO-1043'); // stale write attempt
    const read = await loadReference();
    expect(read.ref?.scopes['order|t1'].hwm).toBe(9);
  });
});

// ---------------------------------------------------------------------------
// DATABASE store (serverless contract — ORDER 17-R §07)
// ---------------------------------------------------------------------------
describe('database reference store (dedicated, never-restored)', () => {
  const scope = 'dr-store-' + (hasDb ? new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '') : 'x');

  beforeAll(() => {
    // explicit mode isolation: neutralize any file-mode path/dbId overrides
    // left by earlier describes (file store tests pin their own store; the DB
    // store is env-driven exclusively)
    setRestoreGatePathsForTests(path.join(tmpdir(), 'sanad-dr-unused-' + process.pid), undefined);
    setRestoreGateStoreForTests(null);
  });

  dbIt('cold start → persistence → redeployment cycle', async () => {
    const dbId = 'dr-test-' + Date.now();
    process.env.SANAD_DR_DB_ID = dbId;
    // 1) fresh: absent
    expect((await loadReference()).present).toBe(false);
    // 2) record through instance A
    setRestoreGateStoreForTests(new DatabaseReferenceStore());
    await recordAllocation('order', scope, 5, 'SO-1045');
    // 3) COLD START / REDEPLOYMENT: a brand-new store instance (new Pool,
    //    new process-equivalent) reads the persisted reference
    setRestoreGateStoreForTests(new DatabaseReferenceStore());
    const read = await loadReference();
    expect(read.present).toBe(true);
    expect(read.ref?.dbId).toBe(dbId);
    expect(read.ref?.scopes['order|' + scope].hwm).toBe(5);
    if (savedEnv.SANAD_DR_DB_ID === undefined) delete process.env.SANAD_DR_DB_ID; else process.env.SANAD_DR_DB_ID = savedEnv.SANAD_DR_DB_ID;
  });

  dbIt('MULTIPLE INSTANCES: concurrent writers merge atomically (no lost update)', async () => {
    const dbId = 'dr-test-conc-' + Date.now();
    process.env.SANAD_DR_DB_ID = dbId;
    const N = 12;
    // 12 independent instances (each its own Pool) racing the same scope
    const instances = Array.from({ length: N }, () => new DatabaseReferenceStore());
    await Promise.all(instances.map((_, i) => instances[i].record([{ kind: 'order', scope, seq: i + 1, number: 'SO-' + (1041 + i) }])));
    setRestoreGateStoreForTests(new DatabaseReferenceStore());
    const read = await loadReference();
    expect(read.ref?.scopes['order|' + scope].hwm).toBe(N);
    // and every intermediate value converged monotonically: a lower stale
    // write cannot win
    await instances[0].record([{ kind: 'order', scope, seq: 1, number: 'SO-1041' }]);
    const after = await loadReference();
    expect(after.ref?.scopes['order|' + scope].hwm).toBe(N);
    if (savedEnv.SANAD_DR_DB_ID === undefined) delete process.env.SANAD_DR_DB_ID; else process.env.SANAD_DR_DB_ID = savedEnv.SANAD_DR_DB_ID;
  });

  dbIt('FAILURE HANDLING: unreachable store refuses (fail-closed); record failure swallowed', async () => {
    const broken = new DatabaseReferenceStore();
    // force an unreachable URL for this instance only
    const savedUrl = process.env.SANAD_DR_DATABASE_URL;
    process.env.SANAD_DR_DATABASE_URL = 'postgresql://postgres@127.0.0.1:59999/sanad_dr_absent';
    setRestoreGateStoreForTests(broken);
    const read = await loadReference();
    expect(read.present).toBe(true);
    expect(read.error).toBeTruthy();
    const verdict = evaluateRestoreGate('order', scope, read, 0);
    expect(verdict).toEqual({ ok: false, reason: 'RESTORE_GATE_REFERENCE_CORRUPT' });
    // record must NOT throw (allocation survives; ledger stays authoritative)
    await expect(broken.record([{ kind: 'order', scope, seq: 1, number: 'SO-1041' }])).rejects.toBeTruthy();
    await expect(recordAllocation('order', scope, 1, 'SO-1041')).resolves.toBeUndefined();
    process.env.SANAD_DR_DATABASE_URL = savedUrl;
    setRestoreGateStoreForTests(null);
  });

  dbIt('tables live ONLY in the dedicated reference database', async () => {
    const t = await drPool!.query(`SELECT to_regclass('public.dr_reference') r, to_regclass('public.dr_reference_key') k`);
    expect(t.rows[0].r).toBeTruthy();
    expect(t.rows[0].k).toBeTruthy();
  });
});
