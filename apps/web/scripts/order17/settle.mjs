#!/usr/bin/env node
/**
 * ORDER 17 §4 B2 — INDEPENDENT, AUDITABLE SETTLEMENT TOOL (Test Administration).
 *
 * Privileged reconciliation of scopes stuck UNVERIFIED with reason
 * DOC_COUNTER_ABOVE_EVIDENCE. Never part of the application runtime; the app
 * cannot reach the function (no EXECUTE grant) and can never clear the state.
 *
 * Usage:
 *   node scripts/order17/settle.mjs --kind order --scope <tenantId> --by <operator>            (dry-run: atomic, always rolls back)
 *   node scripts/order17/settle.mjs --kind order --scope <tenantId> --by <operator> --apply    (real: one transaction)
 *   node scripts/order17/settle.mjs --report                                                   (read-only evidence report for every scope)
 *
 * Secrets: the connection string is read ONLY from the environment
 * (SANAD_SETTLE_DATABASE_URL, falling back to DATABASE_URL) and is never
 * printed, logged, or written to evidence. Verdicts carry numbers and states
 * only. Remote (non-localhost) targets additionally require
 * SANAD_SETTLE_ALLOW_REMOTE=1 so a production settle is always deliberate.
 *
 * Exit codes: 0 = SETTLED / ALREADY_CONSISTENT, 3 = REFUSED_* (fail-closed),
 * 2 = operational error.
 */
import { Client } from 'pg';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const has = (name) => process.argv.includes(name);

function redact(url) {
  try {
    const u = new URL(url);
    u.username = u.password ? '***' : '';
    u.search = '';
    return u.toString();
  } catch { return '***'; }
}

async function main() {
  const rawUrl = process.env.SANAD_SETTLE_DATABASE_URL || process.env.DATABASE_URL;
  if (!rawUrl) {
    console.error('NO_CONNECTION: set SANAD_SETTLE_DATABASE_URL (never store it in files)');
    process.exit(2);
  }
  let host = '';
  try { host = new URL(rawUrl).hostname; } catch { /* leave empty */ }
  if (!['127.0.0.1', 'localhost', '::1'].includes(host) && process.env.SANAD_SETTLE_ALLOW_REMOTE !== '1') {
    console.error(`REFUSED_REMOTE_TARGET: ${redact(rawUrl)} is not localhost — set SANAD_SETTLE_ALLOW_REMOTE=1 to settle a remote database deliberately`);
    process.exit(2);
  }

  const client = new Client({ connectionString: rawUrl });
  await client.connect();

  try {
    if (has('--report')) {
      const report = await reportAll(client);
      emit(report, null);
      process.exit(0);
    }
    const kind = arg('--kind');
    const scope = arg('--scope');
    const by = arg('--by');
    const apply = has('--apply');
    if (!kind || !scope || !by) {
      console.error('usage: settle.mjs --kind <order|quote|invoice|ticket|quoteRequest> --scope <tenantId|year> --by <operator> [--apply]');
      process.exit(2);
    }

    const before = await scopeSnapshot(client, kind, scope);
    const tx = apply ? 'COMMIT' : 'ROLLBACK';
    await client.query('BEGIN');
    let verdict, detail;
    try {
      const r = await client.query(
        `SELECT * FROM settle_doc_counter_scope($1::text, $2::text, $3::text)`, [kind, scope, by]);
      verdict = r.rows[0]?.out_verdict ?? 'NO_VERDICT';
      detail = r.rows[0]?.out_detail ?? null;
    } catch (e) {
      verdict = 'ERROR';
      detail = { error: String(e.message || e).split('\n')[0] };
    }
    const after = (verdict === 'ERROR') ? null : await scopeSnapshot(client, kind, scope);
    await client.query(tx); // dry-run always ROLLBACK — zero persistent effects
    if (verdict === 'ERROR') await client.query('ROLLBACK').catch(() => {});

    const out = {
      tool: 'settle.mjs@order17',
      mode: apply ? 'APPLY' : 'DRY_RUN',
      kind, scope, settledBy: by,
      verdict,
      before, after,
      detail,
      atUtc: new Date().toISOString(),
    };
    emit(out, arg('--out'));
    process.exit(verdict === 'SETTLED' || verdict === 'ALREADY_CONSISTENT' ? 0 : 3);
  } finally {
    await client.end();
  }
}

async function scopeSnapshot(client, kind, scope) {
  const state = await client.query(
    `SELECT status, hwm, reason, "reconciledAt", "reconciledBy" FROM "NumberScopeState"
      WHERE kind = $1 AND scope = $2`, [kind, scope]);
  return { state: state.rows[0] ?? null };
}

async function reportAll(client) {
  const states = await client.query(
    `SELECT kind, scope, status, hwm, reason, "reconciledAt", "reconciledBy"
       FROM "NumberScopeState" ORDER BY kind, scope`);
  const counters = await client.query(
    `SELECT "tenantId", counter, "current" FROM "DocCounter" ORDER BY counter, "tenantId"`);
  const ledger = await client.query(
    `SELECT kind, scope, count(*)::int AS rows, max(seq) AS hwm,
            count(*) FILTER (WHERE source = 'SETTLEMENT_BURN')::int AS burns
       FROM "NumberLedger" GROUP BY kind, scope ORDER BY kind, scope`);
  return { report: 'ORDER17-SETTLEMENT-READ-ONLY', states: states.rows, counters: counters.rows, ledger: ledger.rows };
}

function emit(obj, outFile) {
  const text = JSON.stringify(obj, null, 2);
  if (outFile) {
    mkdirSync(path.dirname(outFile), { recursive: true });
    writeFileSync(outFile, text);
    console.log(`WROTE ${outFile}`);
  } else {
    console.log(text);
  }
}

main().catch((e) => { console.error('FATAL', String(e.message || e).split('\n')[0]); process.exit(2); });
