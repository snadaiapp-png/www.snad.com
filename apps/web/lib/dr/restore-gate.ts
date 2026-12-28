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
 * per-scope High-Water Marks OUTSIDE the database (a small HMAC-signed file in
 * a directory outside the restored database) and consults it on EVERY
 * allocation:
 *
 *   reference absent             → fresh deployment, gate inactive (the first
 *                                  allocation creates it)
 *   reference corrupt/signature  → REFUSE (fail-closed; repair via the
 *                                  reconciliation tool / Test Administration)
 *   foreign reference (dbId)     → REFUSE (fail-closed)
 *   ref.hwm > db.hwm (any scope) → RESTORE PENDING → REFUSE until reconciliation
 *   otherwise                    → allow, then raise the reference to the
 *                                  allocated number (monotonic, GREATEST)
 *
 * Integration contract (documented in docs/rf2/DISASTER-RECOVERY-REPORT.md):
 *   - SANAD_DR_REFERENCE_DIR (default <cwd>/.sanad-dr) MUST live outside the
 *     database and outside any path captured by the DB backup; restoring the
 *     database must never restore this directory.
 *   - SANAD_DR_DB_ID binds the reference to one deployment identity (default
 *     `local-dev`); a reference from another deployment is refused.
 *   - The reference is an advisory floor: the DB-side HWM stays authoritative.
 *     When the reference itself is lost with the whole host, detection of a
 *     rollback is impossible — that absolute limit requires an external
 *     production store and is an owner decision (design-only; nothing is
 *     wired to any external infrastructure).
 *   - HMAC-SHA256 over the canonical payload with a key file (0600) in the
 *     reference directory. SHA256 alone is not treated as authenticity: an
 *     attacker who can rewrite the file could rewrite a checksum with it —
 *     the HMAC key is kept separate from the data and from DB access.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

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

let dirOverride: string | null = null;
let dbIdOverride: string | null = null;
let cache: { ref: Reference; mtimeMs: number; at: number } | null = null;
let chain: Promise<unknown> = Promise.resolve();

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

function ensureKey(): Buffer {
  if (!existsSync(keyFile())) {
    mkdirSync(refDir(), { recursive: true });
    writeFileSync(keyFile(), randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  return Buffer.from(readFileSync(keyFile(), 'utf8').trim(), 'hex');
}

function sign(payload: string, key: Buffer): string {
  return createHmac('sha256', key).update(payload).digest('hex');
}

function parseReference(raw: string): Reference {
  const obj = JSON.parse(raw) as { payload: string; hmac: string };
  if (typeof obj.payload !== 'string' || typeof obj.hmac !== 'string') {
    throw new Error('MALFORMED_REFERENCE_ENVELOPE');
  }
  const key = ensureKey();
  const expected = sign(obj.payload, key);
  const a = Buffer.from(obj.hmac, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Error('REFERENCE_AUTH_FAIL');
  const ref = JSON.parse(obj.payload) as Reference;
  if (ref.version !== REF_VERSION || typeof ref.dbId !== 'string' || typeof ref.scopes !== 'object') {
    throw new Error('UNSUPPORTED_REFERENCE_VERSION');
  }
  return ref;
}

export function readReference(): { present: boolean; ref?: Reference; error?: string } {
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
    const ref = parseReference(readFileSync(f, 'utf8'));
    cache = { ref, mtimeMs: st.mtimeMs, at: Date.now() };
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
export function evaluateRestoreGate(kind: string, scope: string, refInfo: { present: boolean; ref?: Reference; error?: string }, dbHwm: number | null): { ok: true } | { ok: false; reason: string } {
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
export function peekReference(): { present: boolean; ref?: Reference; error?: string } {
  return readReference();
}

function writeReference(ref: Reference) {
  mkdirSync(refDir(), { recursive: true });
  const key = ensureKey();
  const payload = JSON.stringify(ref);
  const envelope = JSON.stringify({ payload, hmac: sign(payload, key) });
  const tmp = `${refFile()}.tmp.${process.pid}`; // RTX-7: per-process tmp name — concurrent writers cannot clobber each other's rename
  writeFileSync(tmp, envelope, { mode: 0o600 });
  renameSync(tmp, refFile());
  cache = null;
}

/**
 * Raise the reference HWM after a successful allocation. Monotonic (GREATEST);
 * never fails the allocation itself — a reference write failure is logged and
 * the DB-side ledger remains the authority.
 */
export function recordAllocation(kind: string, scope: string, seq: number, number: string): void {
  chain = chain.then(() => {
    try {
      const f = refFile();
      let ref: Reference | null = null;
      if (existsSync(f)) {
        try { ref = parseReference(readFileSync(f, 'utf8')); } catch { ref = null; }
      }
      if (!ref) {
        ref = { version: REF_VERSION, dbId: dbId(), updatedUtc: new Date().toISOString(), scopes: {} };
      }
      const k = `${kind}|${scope}`;
      const prev = ref.scopes[k]?.hwm ?? 0;
      ref.scopes[k] = { hwm: Math.max(prev, seq), number, ts: new Date().toISOString() };
      ref.updatedUtc = new Date().toISOString();
      writeReference(ref);
    } catch (e) {
      console.error('[restore-gate] reference write failed (DB ledger stays authoritative):', e);
    }
  });
  return undefined;
}

export function restoreGateDbId(): string { return dbId(); }
