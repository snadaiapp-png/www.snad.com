import { prisma } from '@/lib/db';

type Counter = 'order' | 'quote' | 'invoice' | 'ticket';

/**
 * V4.1 §3 — Atomic DocumentCounter + concurrent-safe number allocation.
 *
 * Replaces the V4.0 count()-based scheme (racy under concurrent creates:
 * two simultaneous requests read the same count and allocate the same
 * number). Allocation is now a single atomic row UPDATE … increment on
 * DocCounter (unique per tenant+counter) — the database serializes the
 * increment, so concurrent callers always receive distinct numbers.
 *
 * Format is preserved exactly: SO-1053, QT-2084, INV-3097, TK-5014 …
 * The migration backfills each row with current = live row count, so the
 * next allocated number continues the previous sequence with no gaps or
 * duplicates.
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

async function bootstrapCounter(tenantId: string, counter: Counter): Promise<void> {
  // Seed a missing row from the live count (continuity with legacy data).
  const count =
    counter === 'order' ? await prisma.order.count({ where: { tenantId } })
    : counter === 'quote' ? await prisma.quotation.count({ where: { tenantId } })
    : counter === 'invoice' ? await prisma.invoice.count({ where: { tenantId } })
    : await prisma.ticket.count({ where: { tenantId } });
  try {
    await prisma.docCounter.upsert({
      where: { tenantId_counter: { tenantId, counter } },
      create: { tenantId, counter, current: count },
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
      return formatDocNumber(counter, row.current);
    } catch (e: unknown) {
      const code = (e as { code?: string }).code;
      if (code === 'P2025') {
        // missing row (fresh tenant) — create from live count, then retry
        await bootstrapCounter(tenantId, counter);
        continue;
      }
      throw e;
    }
  }
  // unreachable in practice; keeps TypeScript happy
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
// Mechanism = the approved DocCounter primitive (same shape as nextDocNumber):
// a single UPDATE … increment on ONE deterministic row — anchor tenant = oldest
// tenant by createdAt, counter key = "quoteRequest:<year>" — the database
// serializes concurrent increments, so concurrent callers always receive
// distinct values. No random retry: the only retry is bounded and deterministic
// (P2025 missing row → bootstrap → retry); P2002 and every other error
// propagate unhidden.
// ---------------------------------------------------------------------------

async function bootstrapRequestSequence(year: number): Promise<void> {
  // Continuity with pre-existing numbers: seed the missing row from the HIGHEST
  // existing sequence for the year (not the row count), so pre-existing
  // requestId values — including historical gaps from the old racy scheme —
  // are never reused.
  const prefix = `SN-Q-${year}-`;
  const rows = await prisma.quoteRequest.findMany({
    where: { requestId: { startsWith: prefix } },
    select: { requestId: true },
  });
  let max = 0;
  for (const r of rows) {
    const n = Number.parseInt(r.requestId.slice(prefix.length), 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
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
      return row.current;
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
