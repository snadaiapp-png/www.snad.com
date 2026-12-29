import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, handleApiError } from '@/lib/api/http';
import { nextDocNumber } from '@/lib/numbering';

type Ctx = { params: Promise<{ id: string }> };

async function POST_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('invoices.manage');
    const tenantId = user.tenantId!;
    const { id } = await ctx.params;
    const order = await prisma.order.findFirst({
      where: { id, tenantId },
      include: { invoices: { select: { id: true } } },
    });
    if (!order) return fail(404, 'NOT_FOUND');
    if (order.invoices.length > 0) return fail(409, 'ALREADY_INVOICED');

    const invoiceNo = await nextDocNumber(tenantId, 'invoice');
    const invoice = await prisma.invoice.create({
      data: {
        tenantId, invoiceNo, orderId: order.id, customerId: order.customerId,
        status: 'UNPAID', total: order.total, dueDate: new Date(Date.now() + 20 * 86400000),
      },
    });
    await prisma.notification.create({
      data: {
        tenantId, type: 'INVOICE',
        titleAr: `فاتورة جديدة ${invoiceNo}`, titleEn: `New invoice ${invoiceNo}`,
        bodyAr: `صدرت فاتورة من الطلب ${order.orderNo} بقيمة ${invoice.total}`, bodyEn: `Invoice issued from order ${order.orderNo} worth ${invoice.total}`,
        link: '/invoices',
      },
    });
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'Invoice', entityId: invoice.id, meta: { invoiceNo, fromOrder: order.orderNo, total: invoice.total }, ip: clientIp(req) });
    return ok(invoice, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
