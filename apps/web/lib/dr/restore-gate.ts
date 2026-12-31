/**
 * RF-2 HARDENING §4 — Fail-Closed Restore Gate (external reference contract).
 *
 * The database alone cannot prove it was not rolled back: after a full-DB
 * restore every in-DB witness (ledger, scope states, counters) rolls back with
 * it and is self-consistent at the OLD point in time. The RF-2 baseline made
 * reconciliation depend on the operator remembering to run an optional
 * manifest reconciliation — the audit demonstrated that a restart without that
 * manual step re-issues erased numbers.
 *
 * This gate removes the manual dependency. It keeps a MONOTONIC reference of
 * per-scope High-Water Marks OUTSIDE the restored database and consults it on
 * EVERY allocation.
 *
 * ORDER 17-R §07 — REFERENCE STORES (serverless-correct): the original file
 * store bound the reference to ONE machine's filesystem. On Vercel every
 * instance has its own ephemeral filesystem: the reference was not shared
 * across instances, silently diverged under concurrency, and was LOST on
 * redeployment and cold start — i.e. the gate disarmed itself exactly in the
 * environment it is needed most. The store is therefore now PLUGGABLE:
 *
 *   file      (default; local dev only)     — the original HMAC-signed file
 *                                             under SANAD_DR_REFERENCE_DIR.
 *   database  (when SANAD_DR_DATABASE_URL)  — a DEDICATED reference database
 *                                             that is NEVER captured by the
 *                                             application backup/restore flow
 *                                             (it holds only monotonic HWM
 *                                             numbers + an HMAC envelope, no
 *                                             customer data). Shared across
 *                                             every instance (row locks),
 *                                             persistent across cold starts
 *                                             and redeployments, and atomic
 *                                             per update (SELECT FOR UPDATE +
 *                                             GREATEST merge in one
 *                                             transaction).
 *
 * Gate verdicts (unchanged contract):
 *   reference absent             → fresh deployment, gate inactive (the first
 *                                  allocation creates it)
 *   reference corrupt/signature  → REFUSE (fail-closed; repair via the
 *                                  reconciliation tool / Test Administration)
 *   store unreachable            → REFUSE (fail-closed; RESTORE GATE must not
 *                                  silently disarm because its store is down)
 *   foreign reference (dbId)     → REFUSE (fail-closed)
 *   ref.hwm > db.hwm (any scope) → RESTORE PENDING → REFUSE until reconciliation
 *   otherwise                    → allow, then raise the reference to the
 *                                  allocated number (monotonic, GREATEST)
 *
 * Integration contract (documented in docs/rf2/DISASTER-RECOVERY-REPORT.md,
 * extended by ORDER 17-R §07 / SANAD-ORDER17-R-SERVERLESS-REPORT.md):
 *   - DB mode: SANAD_DR_DATABASE_URL points at the reference database; it MUST
 *     be a separate database from the application database and MUST be
 *     excluded from every application backup/restore path (restoring the app
 *     database must never touch the reference database).
 *   - SANAD_DR_DB_ID binds the reference to one deployment identity (default
 *     `local-dev`); a reference from another deployment is refused.
 *   - HMAC-SHA256 over the canonical payload: DB mode uses SANAD_DR_HMAC_KEY
 *     (hex, from the secret manager) when provided, otherwise a key row inside
 *     the reference database itself (documented weaker mode — the store is
 *     then both data and key holder; production SHOULD provide the key via
 *     env). File mode keeps the 0600 key file next to the reference (key
 *     separate from data).
 *   - The reference is an advisory floor: the DB-side HWM stays authoritative.
 *     When the reference itself is lost with the whole reference store,
 *     detection of a rollback is impossible — that absolute limit requires a
 *     second independent store and is an owner decision (design-only).
 *   - recordAllocation is AWAITED before the allocated number is returned:
 *     a frozen/lagging serverless instance must never skip the reference
 *     raise (the old fire-and-forget chain could silently miss updates).
 *   - A reference write failure never fails the allocation itself — it is
 *     logged and the DB-side ledger remains the authority.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

const REF_VERSION = 1;
const DEFAULT_DB_ID = 'local-dev';
const CACHE_TTL_MS = 5000;

export class RestoreGateError extends Error {
  constructor(
    public readonly kind: string,
    public readonly scope: string,
    public readonly reason: string,
  ) {
    super(`RESTORE_GATE_REFUSED: ${kind}/${scope} (${reason}) — fail-closed restore gate; privileged reconciliation required`);
    this.name = 'RestoreGateError';
  }
}

type ScopeEntry = { hwm: number; number?: string; ts?: string };
type Reference = {
  version: number;
  dbId: string;
  updatedUtc: string;
  scopes: Record<string, ScopeEntry>;
};

type StoreRead = { present: boolean; ref?: Reference; error?: string };
type RecordEntry = { kind: string; scope: string; seq: number; number: string };

interface ReferenceStore {
  readonly mode: 'file' | 'database';
  load(): Promise<StoreRead>;
  record(entries: RecordEntry[]): Promise<void>;
}

// ---------------------------------------------------------------------------
// shared envelope primitives (identical across both stores)
// ---------------------------------------------------------------------------

let dirOverride: string | null = null;
let dbIdOverride: string | null = null;
let cache: { ref: Reference; mtimeMs: number; at: number } | null = null;

function refDir(): string {
  return dirOverride ?? process.env.SANAD_DR_REFERENCE_DIR ?? path.join(process.cwd(), '.sanad-dr');
}

function dbId(): string {
  return dbIdOverride ?? process.env.SANAD_DR_DB_ID ?? DEFAULT_DB_ID;
}

export function setRestoreGatePathsForTests(dir: string, dbIdValue?: string) {
  dirOverride = dir;
  dbIdOverride = dbIdValue ?? null;
  cache = null;
}

function refFile(): string { return path.join(refDir(), 'reference.json'); }
function keyFile(): string { return path.join(refDir(), 'reference.key'); }

function ensureFileKey(): Buffer {
  if (!existsSync(keyFile())) {
    mkdirSync(refDir(), { recursive: true });
    writeFileSync(keyFile(), randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  return Buffer.from(readFileSync(keyFile(), 'utf8').trim(), 'hex');
}

function sign(payload: string, key: Buffer): string {
  return createHmac('sha256', key).update(payload).digest('hex');
}

function verifyHmac(hmacHex: string, payload: string, key: Buffer): void {
  const expected = sign(payload, key);
  const a = Buffer.from(hmacHex, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Error('REFERENCE_AUTH_FAIL');
}

function parseReference(raw: string, key: Buffer): Reference {
  const obj = JSON.parse(raw) as { payload: string; hmac: string };
  if (typeof obj.payload !== 'string' || typeof obj.hmac !== 'string') {
    throw new Error('MALFORMED_REFERENCE_ENVELOPE');
  }
  verifyHmac(obj.hmac, obj.payload, key);
  const ref = JSON.parse(obj.payload) as Reference;
  if (ref.version !== REF_VERSION || typeof ref.dbId !== 'string' || typeof ref.scopes !== 'object') {
    throw new Error('UNSUPPORTED_REFERENCE_VERSION');
  }
  return ref;
}

function mergeInto(ref: Reference, entries: RecordEntry[]): Reference {
  const next: Reference = {
    version: REF_VERSION,
    dbId: dbId(),
    updatedUtc: new Date().toISOString(),
    scopes: { ...ref.scopes },
  };
  for (const e of entries) {
    const k = `${e.kind}|${e.scope}`;
    const prev = next.scopes[k]?.hwm ?? 0;
    next.scopes[k] = { hwm: Math.max(prev, e.seq), number: e.number, ts: new Date().toISOString() };
  }
  return next;
}

// ---------------------------------------------------------------------------
// FILE store — original behavior, local development only
// ---------------------------------------------------------------------------

export class FileReferenceStore implements ReferenceStore {
  readonly mode = 'file' as const;

  load(): Promise<StoreRead> { return Promise.resolve(this.readSync()); }

  private readSync(): StoreRead {
    const f = refFile();
    if (!existsSync(f)) {
      // RTX-6 (independent review): a surviving HMAC key WITHOUT a reference file
      // is a tamper signal, not a fresh install — the gate must not silently
      // disarm. Only a directory without the key at all is a genuine fresh epoch
      // (administration reset wipes both files together).
      if (existsSync(keyFile())) return { present: true, error: 'REFERENCE_KEY_WITHOUT_REFERENCE' };
      return { present: false };
    }
    try {
      const st = statSync(f);
      if (cache && cache.mtimeMs === st.mtimeMs && Date.now() - cache.at < CACHE_TTL_MS) {
        return { present: true, ref: cache.ref };
      }
      const ref = parseReference(readFileSync(f, 'utf8'), ensureFileKey());
      cache = { ref, mtimeMs: st.mtimeMs, at: Date.now() };
      return { present: true, ref };
    } catch (e) {
      cache = null;
      return { present: true, error: e instanceof Error ? e.message : String(e) };
    }
  }

  async record(entries: RecordEntry[]): Promise<void> {
    const f = refFile();
    let ref: Reference | null = null;
    if (existsSync(f)) {
      try { ref = parseReference(readFileSync(f, 'utf8'), ensureFileKey()); } catch { ref = null; }
    }
    if (!ref) {
      ref = { version: REF_VERSION, dbId: dbId(), updatedUtc: new Date().toISOString(), scopes: {} };
    }
    const next = mergeInto(ref, entries);
    mkdirSync(refDir(), { recursive: true });
    const key = ensureFileKey();
    const payload = JSON.stringify(next);
    const envelope = JSON.stringify({ payload, hmac: sign(payload, key) });
    const tmp = `${f}.tmp.${process.pid}`; // RTX-7: per-process tmp name — concurrent writers cannot clobber each other's rename
    writeFileSync(tmp, envelope, { mode: 0o600 });
    renameSync(tmp, f);
    cache = null;
  }
}

// ---------------------------------------------------------------------------
// DATABASE store — dedicated, never-restored reference database (ORDER 17-R §07)
// Exported for the unit battery (multi-instance / failure-handling proofs) and
// for deployments that need to construct the store explicitly.
// ---------------------------------------------------------------------------

export class DatabaseReferenceStore implements ReferenceStore {
  readonly mode = 'database' as const;
  private pool: Pool | null = null;
  private schemaReady: Promise<void> | null = null;

  private conn(): Pool {
    if (!this.pool) {
      this.pool = new Pool({
        connectionString: process.env.SANAD_DR_DATABASE_URL,
        max: 2, // the reference store is low-traffic; bounded pool per instance
        connectionTimeoutMillis: 5000,
      });
    }
    return this.pool;
  }

  private async ensureSchema(): Promise<void> {
    if (!this.schemaReady) {
      this.schemaReady = (async () => {
        const p = this.conn();
        await p.query(`CREATE TABLE IF NOT EXISTS dr_reference (
          db_id       text PRIMARY KEY,
          envelope    jsonb NOT NULL,
          updated_utc timestamptz NOT NULL DEFAULT now()
        )`);
        await p.query(`CREATE TABLE IF NOT EXISTS dr_reference_key (
          db_id   text PRIMARY KEY,
          key_hex text NOT NULL
        )`);
      })();
      this.schemaReady.catch(() => { this.schemaReady = null; }); // allow retry after a transient failure
    }
    return this.schemaReady;
  }

  private async key(): Promise<Buffer> {
    const envKey = process.env.SANAD_DR_HMAC_KEY;
    if (envKey && /^[0-9a-fA-F]{64}$/.test(envKey.trim())) {
      return Buffer.from(envKey.trim(), 'hex');
    }
    await this.ensureSchema();
    const p = this.conn();
    const found = await p.query(`SELECT key_hex FROM dr_reference_key WHERE db_id = $1`, [dbId()]);
    if (found.rows.length) return Buffer.from(found.rows[0].key_hex, 'hex');
    const generated = randomBytes(32).toString('hex');
    const inserted = await p.query(
      `INSERT INTO dr_reference_key (db_id, key_hex) VALUES ($1, $2)
       ON CONFLICT (db_id) DO NOTHING RETURNING key_hex`, [dbId(), generated]);
    if (inserted.rows.length) return Buffer.from(generated, 'hex');
    const raced = await p.query(`SELECT key_hex FROM dr_reference_key WHERE db_id = $1`, [dbId()]);
    return Buffer.from(raced.rows[0].key_hex, 'hex');
  }

  async load(): Promise<StoreRead> {
    try {
      await this.ensureSchema();
      const k = await this.key();
      const r = await this.conn().query(`SELECT envelope FROM dr_reference WHERE db_id = $1`, [dbId()]);
      if (!r.rows.length) return { present: false };
      const ref = parseReference(JSON.stringify(r.rows[0].envelope), k);
      return { present: true, ref };
    } catch (e) {
      // fail-closed: an unreachable or corrupt reference store REFUSES
      return { present: true, error: e instanceof Error ? e.message : String(e) };
    }
  }

  async record(entries: RecordEntry[]): Promise<void> {
    await this.ensureSchema();
    const k = await this.key();
    const p = this.conn();
    const client = await p.connect();
    try {
      await client.query('BEGIN');
      // serialize per-deployment-reference BEFORE the existence check: a
      // FOR UPDATE on a not-yet-existing row locks nothing, so concurrent
      // first-writes would race (last-committer-wins = lost update). The
      // transaction-scoped advisory lock makes the read-merge-write atomic
      // for any number of instances (same primitive the allocation engine uses).
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('sanad-dr-reference:' || $1))`, [dbId()]);
      // atomic merge: row lock + GREATEST — safe under any number of instances
      const cur = await client.query(`SELECT envelope FROM dr_reference WHERE db_id = $1 FOR UPDATE`, [dbId()]);
      let ref: Reference;
      if (cur.rows.length) {
        ref = parseReference(JSON.stringify(cur.rows[0].envelope), k);
        // a reference from another deployment identity would poison merges — refuse
        if (ref.dbId !== dbId()) throw new Error('RESTORE_GATE_REFERENCE_FOREIGN');
      } else {
        ref = { version: REF_VERSION, dbId: dbId(), updatedUtc: new Date().toISOString(), scopes: {} };
      }
      const next = mergeInto(ref, entries);
      const payload = JSON.stringify(next);
      const envelope = { payload, hmac: sign(payload, k) };
      await client.query(
        `INSERT INTO dr_reference (db_id, envelope, updated_utc) VALUES ($1, $2::jsonb, now())
         ON CONFLICT (db_id) DO UPDATE SET envelope = EXCLUDED.envelope, updated_utc = now()`,
        [dbId(), envelope]);
      await client.query('COMMIT');
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch { /* connection already broken */ }
      throw e;
    } finally {
      client.release();
    }
  }
}

// ---------------------------------------------------------------------------
// store selection + public surface
// ---------------------------------------------------------------------------

let dbStoreSingleton: DatabaseReferenceStore | null = null;
let storeOverrideForTests: ReferenceStore | null = null;

function activeStore(): ReferenceStore {
  if (storeOverrideForTests) return storeOverrideForTests;
  if (process.env.SANAD_DR_DATABASE_URL) {
    dbStoreSingleton ??= new DatabaseReferenceStore();
    return dbStoreSingleton;
  }
  return new FileReferenceStore();
}

/** ORDER 17-R §07 — async reference read through the active store. */
export async function loadReference(): Promise<StoreRead> {
  return activeStore().load();
}

/**
 * Legacy synchronous FILE-store reader (kept for the local battery and tests).
 * NOT serverless-correct — production uses SANAD_DR_DATABASE_URL + loadReference().
 */
export function peekReference(): StoreRead {
  const st = new FileReferenceStore();
  // readSync is private; reuse via a sync path identical to the original:
  const f = refFile();
  if (!existsSync(f)) {
    if (existsSync(keyFile())) return { present: true, error: 'REFERENCE_KEY_WITHOUT_REFERENCE' };
    return { present: false };
  }
  try {
    const st2 = statSync(f);
    if (cache && cache.mtimeMs === st2.mtimeMs && Date.now() - cache.at < CACHE_TTL_MS) {
      return { present: true, ref: cache.ref };
    }
    const ref = parseReference(readFileSync(f, 'utf8'), ensureFileKey());
    cache = { ref, mtimeMs: st2.mtimeMs, at: Date.now() };
    return { present: true, ref };
  } catch (e) {
    cache = null;
    return { present: true, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * §4 gate verdict for one scope. dbHwm is the DB-side persistent HWM (from
 * rf2_scope_gate). Called BEFORE every allocation.
 * ORDERING CONTRACT: the reference MUST be read BEFORE the DB HWM. The DB HWM
 * is monotonic and the reference only ever rises AFTER a DB commit — so with
 * ref(t_ref) read first and db(t_db) read later (t_db ≥ t_ref), db ≥ ref can
 * only be violated by a genuine rollback. The reverse order would let a
 * legitimate in-flight reference raise land between the two reads and cause a
 * spurious refusal under concurrency (measured 1/20 on the battery).
 */
export function evaluateRestoreGate(kind: string, scope: string, refInfo: StoreRead, dbHwm: number | null): { ok: true } | { ok: false; reason: string } {
  if (!refInfo.present) return { ok: true }; // fresh deployment — nothing to detect against yet
  if (refInfo.error || !refInfo.ref) return { ok: false, reason: 'RESTORE_GATE_REFERENCE_CORRUPT' };
  if (refInfo.ref.dbId !== dbId()) return { ok: false, reason: 'RESTORE_GATE_REFERENCE_FOREIGN' };
  const entry = refInfo.ref.scopes[`${kind}|${scope}`];
  if (!entry) return { ok: true };
  const db = typeof dbHwm === 'number' ? dbHwm : 0;
  if (entry.hwm > db) {
    // RTX-9 (independent review): the CLIENT-facing reason must not disclose
    // per-scope HWM values; the precise numbers stay in the server log.
    console.error(`[restore-gate] RESTORE_PENDING ${kind}/${scope}: ref.hwm=${entry.hwm} db.hwm=${db}`);
    return { ok: false, reason: 'RESTORE_PENDING_PRIVILEGED_RECONCILIATION_REQUIRED' };
  }
  return { ok: true };
}

/** Point-in-time reference read (for the ref-before-db ordering contract). */
export async function peekReferenceAsync(): Promise<StoreRead> {
  return loadReference();
}

/**
 * Raise the reference HWM after a successful allocation. Monotonic (GREATEST),
 * ATOMIC under concurrency in both stores, and AWAITED by the allocators so a
 * frozen serverless instance can never skip the raise. A reference write
 * failure never fails the allocation itself — it is logged and the DB-side
 * ledger remains the authority.
 */
export async function recordAllocation(kind: string, scope: string, seq: number, number: string): Promise<void> {
  try {
    await activeStore().record([{ kind, scope, seq, number }]);
  } catch (e) {
    console.error('[restore-gate] reference write failed (DB ledger stays authoritative):', e);
  }
}

export function setRestoreGateStoreForTests(store: ReferenceStore | null) {
  storeOverrideForTests = store;
  cache = null;
}

export function restoreGateDbId(): string { return dbId(); }
