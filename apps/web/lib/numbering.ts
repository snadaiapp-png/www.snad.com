import { prisma } from '@/lib/db';

type Counter = 'order' | 'quote' | 'invoice' | 'ticket';

/**
 * V4.1 §3 — Atomic DocumentCounter + concurrent-safe number allocation.
 *
 * RF-1 (owner-authorized targeted remediation, this changeset): the cold
 * bootstrap of a MISSING DocCounter row previously seeded `current` from the
 * LIVE ROW COUNT of the corresponding document table. Whenever documents had
 * been deleted (internal gaps) or the highest-numbered document was gone, the
 * count lands below the real sequence maximum, so the next allocations either
 * re-issued historical numbers or collided with existing rows (P2002 → HTTP
 * 500, burning one number per failed request until the counter passed the max).
 *
 * The bootstrap now seeds from the HIGHEST VALID EXISTING NUMBER for the same
 * tenant and document type (numeric parse — never lexicographic order), and
 * the allocator additionally verifies that the freshly allocated number is not
 * already taken by a live document (e.g. a counter row left BELOW the live
 * maximum by a partial restore). On a taken number it recovers the maximum
 * from the documents themselves and raises the counter row with an atomic
 * conditional UPDATE (current < max only — it can never lower a concurrent
 * caller's increment), then retries within the same bounded attempt budget.
 *
 * Everything else is preserved exactly:
 * - Atomic increment: one single-statement `UPDATE … increment` on DocCounter
 *   (unique per tenant+counter); the database serializes concurrent callers.
 * - Bounded deterministic retry: exactly 3 attempts, no random backoff.
 * - Concurrent-safe bootstrap: upsert + P2002 → a concurrent caller already
 *   created the row → return and let the retry loop do the atomic increment.
 * - Tenant isolation: every recovery/lookup is scoped by tenantId (SN-Q is
 *   global by design — its requestId unique index is global).
 * - Existing formats (SO/QT/INV/TK/SN-Q), existing UNIQUE constraints, the
 *   annual SN-Q sequence, and unexpected errors propagate unhidden.
 * - No $transaction anywhere: every statement runs standalone, so a failed
 *   bootstrap upsert rolls back only itself and the retry UPDATE always runs
 *   in a fresh implicit transaction.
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
 * Strict numeric parse of a stored document number: `SO-1053` → 1053.
 * Anything that is not exactly `PREFIX-<digits>` is not a valid document
 * number under the current scheme (seed/test artifacts like `QT-TEST-1` are
 * ignored) and never drives the counter. Deliberately NOT a lexicographic
 * comparison: `SO-999` < `SO-1050` numerically, but `SO-999` > `SO-1050`
 * as a string — string ordering would corrupt the recovered maximum.
 */
function parseDocNumericSuffix(counter: Counter, stored: string): number | null {
  const prefix = `${DOC_PREFIX[counter]}-`;
  if (!stored.startsWith(prefix)) return null;
  const rest = stored.slice(prefix.length);
  if (!/^\d+$/.test(rest)) return null;
  const n = Number.parseInt(rest, 10);
  return Number.isSafeInteger(n) ? n : null;
}

/**
 * RF-1 recovery primitive: the highest valid counter value derivable from the
 * live documents of THIS tenant and type. Returns 0 when no valid document
 * exists. Reads only the number column, tenant-scoped, prefix-filtered.
 */
async function recoverMaxCurrent(tenantId: string, counter: Counter): Promise<number> {
  const prefix = `${DOC_PREFIX[counter]}-`;
  let stored: string[];
  if (counter === 'order') {
    stored = (await prisma.order.findMany({ where: { tenantId, orderNo: { startsWith: prefix } }, select: { orderNo: true } })).map((r) => r.orderNo);
  } else if (counter === 'quote') {
    stored = (await prisma.quotation.findMany({ where: { tenantId, quoteNo: { startsWith: prefix } }, select: { quoteNo: true } })).map((r) => r.quoteNo);
  } else if (counter === 'invoice') {
    stored = (await prisma.invoice.findMany({ where: { tenantId, invoiceNo: { startsWith: prefix } }, select: { invoiceNo: true } })).map((r) => r.invoiceNo);
  } else {
    stored = (await prisma.ticket.findMany({ where: { tenantId, ticketNo: { startsWith: prefix } }, select: { ticketNo: true } })).map((r) => r.ticketNo);
  }
  let max = 0;
  for (const no of stored) {
    const numeric = parseDocNumericSuffix(counter, no);
    if (numeric === null) continue;
    const derived = numeric - DOC_OFFSET[counter];
    if (derived > max) max = derived;
  }
  return max;
}

/** Does a LIVE document of this tenant+type already hold this exact number? */
async function docNumberExists(tenantId: string, counter: Counter, number: string): Promise<boolean> {
  switch (counter) {
    case 'order':
      return !!(await prisma.order.findFirst({ where: { tenantId, orderNo: number }, select: { id: true } }));
    case 'quote':
      // Quotations share quoteNo across versions (@@unique tenantId+quoteNo+version);
      // any version occupying the base number makes it taken for new documents.
      return !!(await prisma.quotation.findFirst({ where: { tenantId, quoteNo: number }, select: { id: true } }));
    case 'invoice':
      return !!(await prisma.invoice.findFirst({ where: { tenantId, invoiceNo: number }, select: { id: true } }));
    case 'ticket':
      return !!(await prisma.ticket.findFirst({ where: { tenantId, ticketNo: number }, select: { id: true } }));
  }
}

/**
 * RF-1 repair primitive: raise the counter row to `minCurrent` ONLY if it is
 * currently below it. `updateMany` with `current < minCurrent` is a single
 * atomic conditional statement — it can never lower a value a concurrent
 * caller has already incremented past, and it never creates/overwrites rows.
 */
async function raiseCounterIfBelow(tenantId: string, counter: Counter, minCurrent: number): Promise<void> {
  await prisma.docCounter.updateMany({
    where: { tenantId, counter, current: { lt: minCurrent } },
    data: { current: minCurrent },
  });
}

async function bootstrapCounter(tenantId: string, counter: Counter): Promise<void> {
  // RF-1: seed a missing row from the HIGHEST VALID EXISTING NUMBER of this
  // tenant+type (numeric parse, gaps included in the derivation because the
  // maximum already reflects them) — NOT from the live row count, which
  // re-issued historical numbers whenever documents had been deleted.
  const max = await recoverMaxCurrent(tenantId, counter);
  try {
    await prisma.docCounter.upsert({
      where: { tenantId_counter: { tenantId, counter } },
      create: { tenantId, counter, current: max },
      update: {},
    });
  } catch (e: unknown) {
    const code = (e as { code?: string }).code;
    if (code === 'P2002') {
      // F5 (owner-authorized consolidated remediation) — cold-start race:
      // several concurrent callers all saw the row missing (P2025) and all
      // entered this bootstrap. DocCounter has exactly one unique key
      // (@@unique([tenantId, counter])), so P2002 here can only mean a
      // concurrent caller ALREADY created this row. The deterministic,
      // bounded continuation is to return: the caller's loop retries the
      // single-statement atomic UPDATE ... increment (which the database
      // serializes). No random retry, no masking, no constraint/schema change.
      return;
    }
    throw e;
  }
}

export async function nextDocNumber(tenantId: string, counter: Counter): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const row = await prisma.docCounter.update({
        where: { tenantId_counter: { tenantId, counter } },
        data: { current: { increment: 1 } },
      });
      const number = formatDocNumber(counter, row.current);
      // RF-1 guard: if the allocated number is already held by a live
      // document, the counter row is stale (lost and re-derived below the
      // live maximum, or left behind by a partial restore). Recovery
      // information exists (the documents themselves), so raise the row to
      // the recovered maximum atomically and retry — the caller receives the
      // first number that is genuinely free. If the budget is exhausted the
      // loop throws: failures stay loud, no silent reuse, and the UNIQUE
      // constraints remain the last-resort backstop.
      if (!(await docNumberExists(tenantId, counter, number))) return number;
      const max = await recoverMaxCurrent(tenantId, counter);
      await raiseCounterIfBelow(tenantId, counter, max);
      continue;
    } catch (e: unknown) {
      const code = (e as { code?: string }).code;
      if (code === 'P2025') {
        // missing row (fresh tenant, or counter row lost) — bootstrap from the
        // highest valid existing number, then retry the atomic increment
        await bootstrapCounter(tenantId, counter);
        continue;
      }
      throw e;
    }
  }
  // bounded budget exhausted (pathological counter state) — loud failure, no masking
  throw new Error('DOC_COUNTER_UNAVAILABLE');
}

// ---------------------------------------------------------------------------
// V4.1 D3 (owner-authorized remediation) — atomic GLOBAL sequence for the
// public QuoteRequest reference (SN-Q-YYYY-######), replacing the racy
// count()+1 scheme in quote-engine.ts.
//
// Why GLOBAL and not per-tenant: QuoteRequest.requestId carries a GLOBAL unique
// index (prisma/migrations/20251222000000_init/migration.sql:998
// "QuoteRequest_requestId_key"), unlike SO-/QT-/INV-/TK- numbers which are
// @@unique([tenantId, …]). A per-tenant sequence would allocate the same number
// in two different tenants and fail with P2002. The correct numbering scope
// follows the constraint: one shared sequence per year. Sharing an integer
// exposes nothing tenant-specific.
//
// Mechanism = the approved DocCounter primitive (same shape as nextDocNumber,
// now including the RF-1 max-recovery guard): a single UPDATE … increment on
// ONE deterministic row — anchor tenant = oldest tenant by createdAt, counter
// key = "quoteRequest:<year>" — the database serializes concurrent increments,
// so concurrent callers always receive distinct values. No random retry: the
// only retries are bounded and deterministic (P2025 missing row → bootstrap →
// retry; allocated number already taken → recover max → conditional raise →
// retry). P2002 and every other error propagate unhidden.
// ---------------------------------------------------------------------------

/** Highest valid SN-Q sequence already used for this year (strict numeric parse). */
async function recoverMaxRequestSequence(year: number): Promise<number> {
  const prefix = `SN-Q-${year}-`;
  const rows = await prisma.quoteRequest.findMany({
    where: { requestId: { startsWith: prefix } },
    select: { requestId: true },
  });
  let max = 0;
  for (const r of rows) {
    const rest = r.requestId.slice(prefix.length);
    if (!/^\d+$/.test(rest)) continue; // not a valid sequence reference — ignore
    const n = Number.parseInt(rest, 10);
    if (Number.isSafeInteger(n) && n > max) max = n;
  }
  return max;
}

async function bootstrapRequestSequence(year: number): Promise<void> {
  // Continuity with pre-existing numbers: seed the missing row from the HIGHEST
  // existing sequence for the year (not the row count), so pre-existing
  // requestId values — including historical gaps from the old racy scheme —
  // are never reused.
  const max = await recoverMaxRequestSequence(year);
  const anchor = await prisma.tenant.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } });
  if (!anchor) throw new Error('DOC_COUNTER_NO_TENANT');
  try {
    await prisma.docCounter.upsert({
      where: { tenantId_counter: { tenantId: anchor.id, counter: `quoteRequest:${year}` } },
      create: { tenantId: anchor.id, counter: `quoteRequest:${year}`, current: max },
      update: {},
    });
  } catch (e: unknown) {
    const code = (e as { code?: string }).code;
    if (code === 'P2002') {
      // F5 (owner-authorized consolidated remediation) — cold-start race on
      // the first concurrent requests of a new year (or after a counter-row
      // loss): every caller saw P2025 and entered this bootstrap; the upsert
      // is not a native ON CONFLICT on this connector, so losers surface
      // P2002 on (tenantId, counter). P2002 here proves a concurrent caller
      // ALREADY created the row — return and let the caller's bounded loop
      // retry the atomic UPDATE ... increment. Deterministic, limited,
      // no random retry, no masking, no constraint/schema change.
      return;
    }
    throw e;
  }
}

export async function nextRequestSequence(year: number): Promise<number> {
  const key = `quoteRequest:${year}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const anchor = await prisma.tenant.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } });
      if (!anchor) throw new Error('DOC_COUNTER_NO_TENANT');
      const row = await prisma.docCounter.update({
        where: { tenantId_counter: { tenantId: anchor.id, counter: key } },
        data: { current: { increment: 1 } },
      });
      // RF-1 guard (same primitive as nextDocNumber): if the allocated
      // reference is already held by a live QuoteRequest (stale counter row —
      // e.g. partial restore), recover the year maximum and raise the row
      // atomically (conditional raise never lowers), then retry. Bounded;
      // exhaustion stays loud.
      const requestId = `SN-Q-${year}-${String(row.current).padStart(6, '0')}`;
      const taken = await prisma.quoteRequest.findFirst({ where: { requestId }, select: { id: true } });
      if (!taken) return row.current;
      const max = await recoverMaxRequestSequence(year);
      await prisma.docCounter.updateMany({
        where: { tenantId: anchor.id, counter: key, current: { lt: max } },
        data: { current: max },
      });
      continue;
    } catch (e: unknown) {
      const code = (e as { code?: string }).code;
      if (code === 'P2025') {
        // missing row (first use for this year) — bootstrap, then retry
        await bootstrapRequestSequence(year);
        continue;
      }
      throw e;
    }
  }
  throw new Error('DOC_COUNTER_UNAVAILABLE');
}
