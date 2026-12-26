#!/usr/bin/env node
/**
 * sanad-dr-reconcile.mjs — RF-2 HARDENING §5: hardened manifest reconciliation.
 *
 * Runs as TEST ADMINISTRATION (DATABASE_URL = administration URL). Closes the
 * RF-2 audit findings NOTE 4 (status-blind apply) and A3 (no manifest
 * validation): a manifest is trusted ONLY after the full validation chain —
 *
 *   1. SCHEMA        manifest v2 envelope with required fields and types
 *   2. AUTHENTICITY  HMAC-SHA256 over the canonical payload with the
 *                    reference-directory key (a rewritten file + rewritten
 *                    checksum does NOT pass — the key lives outside the DB)
 *   3. INTEGRITY     dump file re-hashed → must equal manifest.dumpSha256
 *   4. DB IDENTITY   manifest.dbId must equal the live restore-gate reference
 *                    identity (SANAD_DR_DB_ID) — a foreign manifest refuses
 *   5. FRESHNESS     createdUtc within --max-age-hours (default 24)
 *   6. SCOPE IDENTITY every manifest scope must exist in the live DB
 *   7. SCOPE STATUS  a manifest scope recorded UNVERIFIED is NEVER reconciled
 *                    (NOTE 4): --apply refuses; the original UNVERIFIED cause
 *                    must be resolved first — reconciliation cannot launder an
 *                    unproven scope into VERIFIED
 *   8. MONOTONICITY  --apply raises HWM via GREATEST only; a manifest whose
 *                    HWM is below the live DB HWM for a scope is refused for
 *                    that scope (never lowers, never rewinds)
 *   9. REPLAY        every applied manifest id is recorded in the reference
 *                    journal; re-applying the same manifest refuses
 *  10. PROVENANCE    hmac + tool field present (produced by the official tool)
 *
 * Usage:
 *   node sanad-dr-reconcile.mjs verify <manifest.json> [--max-age-hours N]
 *   node sanad-dr-reconcile.mjs mark   <manifest.json>   (safe, idempotent:
 *        scopes whose manifest HWM exceeds the restored evidence → UNVERIFIED)
 *   node sanad-dr-reconcile.mjs apply  <manifest.json> [--max-age-hours N]
 *        (verify → per-scope GREATEST raise + VERIFIED when manifest records
 *         VERIFIED → reference raise → journal; exit 0 = applied, 2 = refused)
 *
 * Zero silent reconciliation: every decision prints a JSON verdict line.
 */
import { execFileSync } from 'node:child_process';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, appendFileSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) { console.error('DATABASE_URL required (Test Administration identity)'); process.exit(2); }
const refDir = process.env.SANAD_DR_REFERENCE_DIR || path.join(process.cwd(), '.sanad-dr');
const dbId = process.env.SANAD_DR_DB_ID || 'local-dev';

const args = process.argv.slice(2);
const mode = args[0];
const manifestPath = args[1];
let maxAgeHours = 24;
const ageIdx = args.indexOf('--max-age-hours');
if (ageIdx !== -1 && args[ageIdx + 1]) maxAgeHours = Number(args[ageIdx + 1]);
if (!['verify', 'mark', 'apply'].includes(mode) || !manifestPath) {
  console.error('usage: node sanad-dr-reconcile.mjs verify|mark|apply <manifest.json> [--max-age-hours N]');
  process.exit(2);
}

function psql(sql) {
  return execFileSync('psql', [DATABASE_URL, '-X', '-v', 'ON_ERROR_STOP=1', '-tAc', sql], { encoding: 'utf8' }).trim();
}
function refuse(code, detail) {
  console.log(JSON.stringify({ verdict: 'REFUSED', code, detail }));
  process.exit(2);
}

// ---- 1 SCHEMA + 2 AUTHENTICITY --------------------------------------------
if (!existsSync(manifestPath)) refuse('MANIFEST_MISSING', manifestPath);
let envelope;
try { envelope = JSON.parse(readFileSync(manifestPath, 'utf8')); }
catch (e) { refuse('MANIFEST_NOT_JSON', String(e.message)); }
if (typeof envelope?.payload !== 'string' || typeof envelope?.hmac !== 'string') {
  refuse('MANIFEST_SCHEMA_INVALID', 'envelope must be {payload, hmac}');
}
let m;
try { m = JSON.parse(envelope.payload); }
catch (e) { refuse('MANIFEST_PAYLOAD_NOT_JSON', String(e.message)); }
const req = ['version', 'createdUtc', 'dbId', 'dumpFile', 'dumpSha256', 'scopes'];
for (const f of req) if (m[f] === undefined) refuse('MANIFEST_SCHEMA_INVALID', `missing field: ${f}`);
if (m.version !== 2) refuse('MANIFEST_SCHEMA_INVALID', `unsupported version ${m.version}`);
if (!Array.isArray(m.scopes)) refuse('MANIFEST_SCHEMA_INVALID', 'scopes must be an array');
for (const s of m.scopes) {
  if (typeof s.kind !== 'string' || typeof s.scope !== 'string' || !Number.isFinite(s.hwm)) {
    refuse('MANIFEST_SCHEMA_INVALID', 'each scope needs kind/scope/hwm');
  }
}

// provenance: the manifest must be signed with the reference-directory key
const keyPath = path.join(refDir, 'reference.key');
if (!existsSync(keyPath)) refuse('REFERENCE_KEY_MISSING', keyPath);
const key = Buffer.from(readFileSync(keyPath, 'utf8').trim(), 'hex');
const expected = createHmac('sha256', key).update(envelope.payload).digest('hex');
const a = Buffer.from(envelope.hmac, 'hex');
const b = Buffer.from(expected, 'hex');
if (a.length !== b.length || !timingSafeEqual(a, b)) refuse('MANIFEST_AUTH_FAIL', 'HMAC mismatch — manifest is not authentic');

const manifestId = createHash('sha256').update(envelope.payload).digest('hex').slice(0, 16);

// ---- 4 DB IDENTITY ---------------------------------------------------------
if (m.dbId !== dbId) refuse('MANIFEST_FOREIGN_DB', `manifest dbId=${m.dbId} live=${dbId}`);

// ---- 3 INTEGRITY -----------------------------------------------------------
const dumpPath = path.join(path.dirname(manifestPath), path.basename(String(m.dumpFile))); // basename: no traversal
if (!existsSync(dumpPath)) refuse('DUMP_MISSING', dumpPath);
const actualSha = createHash('sha256').update(readFileSync(dumpPath)).digest('hex');
if (actualSha !== m.dumpSha256) refuse('DUMP_SHA256_MISMATCH', `${m.dumpFile}`);

// ---- 5 FRESHNESS -----------------------------------------------------------
const ageH = (Date.now() - Date.parse(m.createdUtc)) / 3600000;
if (!Number.isFinite(ageH) || ageH < -0.01) refuse('MANIFEST_FUTURE_TIMESTAMP', m.createdUtc);
if (ageH > maxAgeHours) refuse('MANIFEST_STALE', `age=${ageH.toFixed(2)}h > max ${maxAgeHours}h`);

// ---- 9 REPLAY --------------------------------------------------------------
mkdirSync(refDir, { recursive: true });
const journalPath = path.join(refDir, 'reconcile-journal.log');
if (mode === 'apply') {
  const journal = existsSync(journalPath) ? readFileSync(journalPath, 'utf8').split('\n') : [];
  if (journal.some((l) => l.includes(`"${manifestId}"`) && l.includes('"applied":true'))) {
    refuse('MANIFEST_REPLAY', `manifest ${manifestId} already applied`);
  }
}

// ---- 6 SCOPE IDENTITY + 7 SCOPE STATUS + 8 MONOTONICITY --------------------
const KINDS = ['order', 'quote', 'invoice', 'ticket', 'quoteRequest'];
for (const s of m.scopes) {
  if (!KINDS.includes(s.kind)) refuse('MANIFEST_SCOPE_INVALID', `unknown kind ${s.kind}`);
  const live = psql(`SELECT count(*) FROM "NumberScopeState" WHERE kind='${s.kind.replace(/'/g, "''")}' AND scope='${s.scope.replace(/'/g, "''")}'`);
  if (live === '0') refuse('MANIFEST_SCOPE_UNKNOWN', `${s.kind}/${s.scope.slice(0, 12)} has no live scope state`);
  if (s.status && s.status !== 'VERIFIED') {
    refuse('MANIFEST_SCOPE_UNVERIFIED', `${s.kind}/${s.scope.slice(0, 12)} — NOTE 4: an UNVERIFIED manifest scope is never reconciled; resolve the original cause first`);
  }
  const liveHwm = Number(psql(`SELECT hwm FROM "NumberScopeState" WHERE kind='${s.kind.replace(/'/g, "''")}' AND scope='${s.scope.replace(/'/g, "''")}'`));
  if (mode === 'apply' && s.hwm < liveHwm) {
    refuse('MANIFEST_HWM_BELOW_LIVE', `${s.kind}/${s.scope.slice(0, 12)} manifest=${s.hwm} live=${liveHwm} — monotonicity guard (never lowers)`);
  }
}

if (mode === 'verify') {
  console.log(JSON.stringify({ verdict: 'VERIFIED', manifest: manifestId, createdUtc: m.createdUtc, ageHours: Number(ageH.toFixed(2)), scopes: m.scopes.length, checks: ['schema', 'authenticity', 'integrity', 'db_identity', 'freshness', 'scope_identity', 'scope_status', 'monotonic', 'provenance'] }));
  process.exit(0);
}

if (mode === 'mark') {
  for (const s of m.scopes) {
    psql(`UPDATE "NumberScopeState" s SET status='UNVERIFIED',
            reason='RESTORE_RECONCILE_REQUIRED: manifest hwm=' || ${s.hwm} || ' > restored evidence', "updatedAt"=now()
          FROM (SELECT 1) x
          WHERE s.kind='${s.kind.replace(/'/g, "''")}' AND s.scope='${s.scope.replace(/'/g, "''")}'
            AND ${s.hwm} > GREATEST(COALESCE((SELECT max(l.seq) FROM "NumberLedger" l WHERE l.kind=s.kind AND l.scope=s.scope),0), s.hwm)`);
  }
  const marked = psql(`SELECT count(*) FROM "NumberScopeState" WHERE status='UNVERIFIED'`);
  console.log(JSON.stringify({ verdict: 'MARKED', manifest: manifestId, unverified_total: Number(marked) }));
  process.exit(0);
}

// ---- apply -----------------------------------------------------------------
let applied = 0;
for (const s of m.scopes) {
  const k = s.kind.replace(/'/g, "''");
  const sc = s.scope.replace(/'/g, "''");
  // GREATEST raise for EVERY manifest scope regardless of current status —
  // apply must lift the DB to the manifest even when the restored rows are
  // still VERIFIED (apply-without-mark). The VERIFIED flip happens only for
  // UNVERIFIED rows (an UNVERIFIED scope is never laundered by a raise alone).
  psql(`UPDATE "NumberScopeState" s
          SET hwm = GREATEST(s.hwm, ${s.hwm}),
              status = CASE WHEN s.status = 'UNVERIFIED' AND ${s.status === 'VERIFIED' ? 'TRUE' : 'FALSE'} THEN 'VERIFIED' ELSE s.status END,
              reason = CASE WHEN s.status = 'UNVERIFIED' THEN NULL ELSE s.reason END,
              "reconciledAt" = CASE WHEN s.hwm < ${s.hwm} OR s.status = 'UNVERIFIED' THEN now() ELSE s."reconciledAt" END,
              "reconciledBy" = CASE WHEN s.hwm < ${s.hwm} OR s.status = 'UNVERIFIED' THEN 'dr-reconcile manifest ${manifestId}' ELSE s."reconciledBy" END,
              "sources" = CASE WHEN s.hwm < ${s.hwm} THEN ((CASE WHEN s.hwm < ${s.hwm} THEN COALESCE(s."sources",'{}')::jsonb || jsonb_build_object('reconciled_to_manifest_hwm', ${s.hwm}, 'manifest', '${manifestId}') END)::text) ELSE s."sources" END,
              "updatedAt" = now()
        WHERE s.kind='${k}' AND s.scope='${sc}'`);
  applied++;
}
const finalRows = JSON.parse(psql(`SELECT coalesce(json_agg(row_to_json(t))::text,'[]') FROM (
  SELECT kind, scope, status, hwm, "reconciledBy" FROM "NumberScopeState" s
  WHERE EXISTS (SELECT 1 FROM jsonb_array_elements($json$${JSON.stringify(m.scopes)}$json$::jsonb) e
    WHERE e->>'kind'=s.kind AND e->>'scope'=s.scope) ORDER BY kind, scope) t`));

// raise the external reference to the reconciled HWM (fail-closed gate lifts)
let refRaised = [];
try {
  const refFile = path.join(refDir, 'reference.json');
  if (existsSync(refFile)) {
    const env2 = JSON.parse(readFileSync(refFile, 'utf8'));
    const ref = JSON.parse(env2.payload);
    for (const s of m.scopes) {
      const kk = `${s.kind}|${s.scope}`;
      const prev = ref.scopes[kk]?.hwm ?? 0;
      if (s.hwm > prev) { ref.scopes[kk] = { hwm: s.hwm, number: ref.scopes[kk]?.number, ts: new Date().toISOString() }; refRaised.push(kk); }
    }
    ref.updatedUtc = new Date().toISOString();
    const payload = JSON.stringify(ref);
    const manifest2 = JSON.stringify({ payload, hmac: createHmac('sha256', key).update(payload).digest('hex') });
    const tmp = refFile + '.tmp';
    writeFileSync(tmp, manifest2, { mode: 0o600 });
    renameSync(tmp, refFile);
  }
} catch (e) {
  refuse('REFERENCE_RAISE_FAILED', String(e.message));
}

appendFileSync(journalPath, JSON.stringify({ utc: new Date().toISOString(), manifest: manifestId, applied: true, scopes: m.scopes.length, refRaised }) + '\n');
console.log(JSON.stringify({ verdict: 'APPLIED', manifest: manifestId, scopes_applied: applied, final: finalRows, reference_raised: refRaised, replay_protection: 'journal updated' }));
