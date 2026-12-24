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
  await prisma.docCounter.upsert({
    where: { tenantId_counter: { tenantId, counter } },
    create: { tenantId, counter, current: count },
    update: {},
  });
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
