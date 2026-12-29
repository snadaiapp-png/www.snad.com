import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser } from '@/lib/auth/session';
import { ok, handleApiError, paginationParams } from '@/lib/api/http';

async function GET_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('invoices.view');
    const tenantId = user.tenantId!;
    const url = new URL(req.url);
    const q = url.searchParams.get('q')?.trim() ?? '';
    const status = url.searchParams.get('status') ?? '';
    const { skip, take, page, pageSize } = paginationParams(url);
    const where = {
      tenantId,
      // Status OVERDUE is virtual: UNPAID + past due date
      ...(status === 'OVERDUE'
        ? { status: 'UNPAID', dueDate: { lt: new Date() } }
        : status ? { status } : {}),
      ...(q ? { OR: [{ invoiceNo: { contains: q, mode: 'insensitive' as const } }, { customer: { name: { contains: q, mode: 'insensitive' as const } } }] } : {}),
    };
    const [rows, count] = await Promise.all([
      prisma.invoice.findMany({
        where, orderBy: { createdAt: 'desc' }, skip, take,
        select: {
          id: true, invoiceNo: true, status: true, total: true, dueDate: true, createdAt: true,
          customer: { select: { id: true, name: true } },
          order: { select: { orderNo: true } },
          quotation: { select: { quoteNo: true } },
        },
      }),
      prisma.invoice.count({ where }),
    ]);
    const items = rows.map((inv) => ({
      ...inv,
      status: inv.status === 'UNPAID' && inv.dueDate && inv.dueDate.getTime() < Date.now() ? 'OVERDUE' : inv.status,
    }));
    return ok({ items, page, pageSize, total: count });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}
