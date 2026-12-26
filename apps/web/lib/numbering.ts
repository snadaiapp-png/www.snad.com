import { prisma } from '@/lib/db';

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

export async function nextDocNumber(tenantId: string, counter: Counter): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt++) {
    // One $queryRaw call = one database transaction: counter increment +
    // NumberLedger insert commit together (RF-2 atomicity requirement).
    const rows: AllocatorRow[] = await prisma.$queryRaw<AllocatorRow[]>`SELECT * FROM allocate_doc_number(${counter}::text, ${tenantId}::text)`;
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
    return number;
  }
  // bounded budget exhausted (pathological counter state) — loud failure, no masking
  throw new Error('DOC_COUNTER_UNAVAILABLE');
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
    const rows: RequestAllocatorRow[] = await prisma.$queryRaw<RequestAllocatorRow[]>`SELECT * FROM allocate_request_number(${year}::int)`;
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
    return r.out_seq;
  }
  throw new Error('DOC_COUNTER_UNAVAILABLE');
}
