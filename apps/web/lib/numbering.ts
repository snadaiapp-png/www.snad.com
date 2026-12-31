import { prisma } from '@/lib/db';
import { evaluateRestoreGate, loadReference, recordAllocation, RestoreGateError } from '@/lib/dr/restore-gate';
import { Prisma } from '@prisma/client';

// re-exported for API edges that need to raise the external reference after a
// transactional commit (NB-1 conversion)
export { recordAllocation };

type Counter = 'order' | 'quote' | 'invoice' | 'ticket';

/**
 * V4.1 §3 — Atomic DocumentCounter + concurrent-safe number allocation.
 *
 * RF-2 (owner-authorized architectural remediation): permanent number
 * integrity. Allocation moved into SECURITY DEFINER database functions
 * (`allocate_doc_number` / `allocate_request_number`, migration
 * 20251226100000_rf2_number_ledger) so that the counter increment and the
 * append-only NumberLedger record commit in the SAME single-statement
 * transaction. A deleted document can no longer erase the evidence that its
 * number was used, a burned number (allocation committed, creation failed) is
 * never re-issued, and every scope's history is proven by evidence — a scope
 * whose history cannot be proven is UNVERIFIED and refuses allocation
 * (fail-closed) until privileged reconciliation.
 *
 * Preserved exactly from the prior gates:
 * - Formats (SO/QT/INV/TK-<OFFSET+seq>, SN-Q-<year>-<6-digit>), DOC_PREFIX,
 *   DOC_OFFSET, formatDocNumber, and the public signatures of nextDocNumber /
 *   nextRequestSequence (all callers unchanged).
 * - Bounded deterministic retry: exactly 3 attempts, no random backoff.
 * - Concurrent-safe bootstrap: performed INSIDE the allocator (row upsert +
 *   serialized atomic UPDATE ... increment; the database serializes callers).
 * - Tenant isolation: doc kinds scope = tenantId (matching @@unique([tenantId,
 *   …])); SN-Q scope = year (matching the GLOBAL requestId unique index).
 * - The document UNIQUE constraints remain the persistence backstop.
 * - Unexpected errors propagate unhidden — no catch-all anywhere.
 *
 * Allocator signal protocol (no exceptions on retryable/integrity paths, so a
 * signal can never roll back the state change that accompanies it):
 *   seq = -1  → allocated number already held by the NumberLedger (counter
 *               behind the ledger HWM: lost/lowered counter, partial restore).
 *               The allocator has ALREADY raised the counter to the ledger HWM
 *               atomically in the same call → deterministic bounded retry.
 *   seq = -2  → a LIVE document holds the allocated number (evidence the
 *               ledger is incomplete) → the allocator flagged the scope
 *               UNVERIFIED → loud failure here; no silent healing.
 *   RAISE     → NUMBER_SCOPE_UNVERIFIED (fail-closed gate: unknown history,
 *               missing evidence consistency, or flagged scope) / INVALID_KIND
 *               / INVALID_TENANT / INVALID_YEAR / NUMBER_NO_TENANT — raised
 *               strictly BEFORE any write, propagate unhidden.
 */
export const DOC_PREFIX: Record<Counter, string> = {
  order: 'SO',
  quote: 'QT',
  invoice: 'INV',
  ticket: 'TK',
};

export const DOC_OFFSET: Record<Counter, number> = {
  order: 1040,
  quote: 2080,
  invoice: 3090,
  ticket: 5010,
};

export function formatDocNumber(counter: Counter, current: number): string {
  return `${DOC_PREFIX[counter]}-${DOC_OFFSET[counter] + current}`;
}

/**
 * RF-2 fail-closed signal surfaced as a typed error: the scope's number
 * history is not provably intact, so allocation REFUSES instead of risking a
 * suspect number. Reconciliation is an administration operation — the
 * application can never clear this state.
 */
export class NumberScopeUnverifiedError extends Error {
  constructor(
    public readonly kind: string,
    public readonly scope: string,
    public readonly reason: string,
  ) {
    super(`NUMBER_SCOPE_UNVERIFIED: ${kind}/${scope} (${reason}) — allocation refused until privileged reconciliation`);
    this.name = 'NumberScopeUnverifiedError';
  }
}

type AllocatorRow = { out_seq: number; out_number: string | null };
type RequestAllocatorRow = { out_seq: number; out_request_id: string | null };

/**
 * The allocator protocol against ANY Prisma client handle — the global client
 * (standalone call = its own single-statement transaction, the RF-2 pattern)
 * or an interactive-transaction client (NB-1 conversion: the allocator JOINS
 * the caller's transaction, so counter+ledger+document+claim commit or roll
 * back as ONE unit). The SECURITY DEFINER allocator takes its per-scope
 * advisory lock first (transaction-scoped) and never commits internally, so
 * both modes satisfy the atomicity contract. Lock order in the transaction
 * mode: caller locks (request) → allocator locks (numbering scope) — never
 * nested in reverse anywhere → deadlock-free.
 */
type RawClient = { $queryRaw: Prisma.TransactionClient['$queryRaw'] };

export async function nextDocNumberWith(client: RawClient, tenantId: string, counter: Counter): Promise<{ number: string; seq: number }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    // §4 fail-closed restore gate: refuse while the external reference proves
    // the database was rolled back. Reference is read BEFORE the DB HWM
    // (ordering contract on evaluateRestoreGate — no false positives under
    // concurrency). ORDER 17-R §07: the read goes through the pluggable store
    // (file locally, dedicated never-restored reference DB on serverless).
    const refInfo = await loadReference();
    const gate = await scopeGateRowWith(client, counter, tenantId);
    const verdict = evaluateRestoreGate(counter, tenantId, refInfo, gate?.out_hwm ?? null);
    if (!verdict.ok) throw new RestoreGateError(counter, tenantId, verdict.reason);
    let rows: AllocatorRow[];
    try {
      rows = await client.$queryRaw<AllocatorRow[]>`SELECT * FROM allocate_doc_number(${counter}::text, ${tenantId}::text)`;
    } catch (e) {
      // §9 (audit A4): the allocator's fail-closed gate RAISE is a typed, safe,
      // non-corrupting state — surface it as NumberScopeUnverifiedError so the
      // API edge maps it to 503 + Retry-After instead of a generic 500.
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes('NUMBER_SCOPE_UNVERIFIED')) {
        throw new NumberScopeUnverifiedError(counter, tenantId, 'NUMBER_SCOPE_UNVERIFIED');
      }
      throw e;
    }
    const r = rows[0];
    if (!r) throw new Error('DOC_ALLOCATOR_EMPTY_RESULT');
    if (r.out_seq === -1) continue; // ledger-held — allocator raised the counter to the ledger HWM in the same call
    if (r.out_seq === -2) {
      throw new NumberScopeUnverifiedError(counter, tenantId, 'LIVE_DOCUMENT_HOLDS_ALLOCATED_NUMBER');
    }
    if (r.out_seq < 0) throw new Error('DOC_ALLOCATOR_SENTINEL');
    const number = formatDocNumber(counter, r.out_seq);
    // Defense in depth: the app-side format must equal the allocator's number.
    if (r.out_number !== number) throw new Error('DOC_ALLOCATOR_FORMAT_MISMATCH');
    return { number, seq: r.out_seq };
  }
  // bounded budget exhausted (pathological counter state) — loud failure, no masking
  throw new Error('DOC_COUNTER_UNAVAILABLE');
}

export async function nextDocNumber(tenantId: string, counter: Counter): Promise<string> {
  const { number, seq } = await nextDocNumberWith(prisma, tenantId, counter);
  // ORDER 17-R §07: awaited — a frozen serverless instance must never skip
  // the reference raise after the number has been handed out.
  await recordAllocation(counter, tenantId, seq, number);
  return number;
}

/**
 * §4: scoped verdict metadata via the SECURITY DEFINER read primitive
 * (rf2_scope_gate) — the app has no direct SELECT on the ledger tables.
 * Returns null when the scope has no state row yet.
 */
type GateRow = { out_status: string | null; out_hwm: number | null };
async function scopeGateRowWith(client: RawClient, kind: string, scope: string): Promise<GateRow | null> {
  const rows: GateRow[] = await client.$queryRaw<GateRow[]>`SELECT * FROM rf2_scope_gate(${kind}::text, ${scope}::text)`;
  return rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// SN-Q — atomic GLOBAL sequence per year (public QuoteRequest reference).
// The requestId unique index is GLOBAL (init migration :998), so the sequence
// scope is one shared sequence per year; the allocator anchors the runtime
// cache row on the oldest tenant exactly like the prior mechanism. Ledger
// scope = '<year>' → global uniqueness is enforced by the database, not by
// application checks. Signature unchanged (quote-engine call site untouched).
// ---------------------------------------------------------------------------
export async function nextRequestSequence(year: number): Promise<number> {
  for (let attempt = 0; attempt < 3; attempt++) {
    // §4 fail-closed restore gate (SN-Q scopes are global year scopes);
    // reference BEFORE database (ordering contract); pluggable store per
    // ORDER 17-R §07.
    const refInfo = await loadReference();
    const gate = await scopeGateRowWith(prisma, 'quoteRequest', String(year));
    const verdict = evaluateRestoreGate('quoteRequest', String(year), refInfo, gate?.out_hwm ?? null);
    if (!verdict.ok) throw new RestoreGateError('quoteRequest', String(year), verdict.reason);
    let rows: RequestAllocatorRow[];
    try {
      rows = await prisma.$queryRaw<RequestAllocatorRow[]>`SELECT * FROM allocate_request_number(${year}::int)`;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes('NUMBER_SCOPE_UNVERIFIED')) {
        throw new NumberScopeUnverifiedError('quoteRequest', String(year), 'NUMBER_SCOPE_UNVERIFIED');
      }
      throw e;
    }
    const r = rows[0];
    if (!r) throw new Error('DOC_ALLOCATOR_EMPTY_RESULT');
    if (r.out_seq === -1) continue;
    if (r.out_seq === -2) {
      throw new NumberScopeUnverifiedError('quoteRequest', String(year), 'LIVE_DOCUMENT_HOLDS_ALLOCATED_NUMBER');
    }
    if (r.out_seq < 0) throw new Error('DOC_ALLOCATOR_SENTINEL');
    // The allocator already emitted the canonical `SN-Q-<year>-<6-digit>` form;
    // verify it matches the app-side convention before returning the sequence.
    const expected = `SN-Q-${year}-${String(r.out_seq).padStart(6, '0')}`;
    if (r.out_request_id !== expected) throw new Error('DOC_ALLOCATOR_FORMAT_MISMATCH');
    await recordAllocation('quoteRequest', String(year), r.out_seq, r.out_request_id);
    return r.out_seq;
  }
  throw new Error('DOC_COUNTER_UNAVAILABLE');
}
