import { prisma } from '@/lib/db';

type Counter = 'order' | 'quote' | 'invoice' | 'ticket';

/** Sequence numbering per tenant: SO-1053, QT-2084, INV-3097, TK-5014 … */
export async function nextDocNumber(tenantId: string, counter: Counter): Promise<string> {
  let n: number;
  switch (counter) {
    case 'order':
      n = await prisma.order.count({ where: { tenantId } });
      return `SO-${1040 + n}`;
    case 'quote':
      n = await prisma.quotation.count({ where: { tenantId } });
      return `QT-${2080 + n}`;
    case 'invoice':
      n = await prisma.invoice.count({ where: { tenantId } });
      return `INV-${3090 + n}`;
    case 'ticket':
      n = await prisma.ticket.count({ where: { tenantId } });
      return `TK-${5010 + n}`;
  }
}
