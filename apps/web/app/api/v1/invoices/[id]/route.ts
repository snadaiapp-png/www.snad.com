import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';

type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.object({ action: z.enum(['mark-paid', 'void']) });

async function PATCH_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('invoices.manage');
    const tenantId = user.tenantId!;
    const { id } = await ctx.params;
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { action } = parsed.data;

    const invoice = await prisma.invoice.findFirst({ where: { id, tenantId } });
    if (!invoice) return fail(404, 'NOT_FOUND');
    if (invoice.status === 'VOID') return fail(409, 'ALREADY_VOID');

    if (action === 'mark-paid') {
      const updated = await prisma.invoice.update({ where: { id }, data: { status: 'PAID' } });
      await audit({ tenantId, userId: user.id, action: 'STATUS_CHANGE', entity: 'Invoice', entityId: id, meta: { invoiceNo: invoice.invoiceNo, to: 'PAID' }, ip: clientIp(req) });
      return ok(updated);
    }
    const updated = await prisma.invoice.update({ where: { id }, data: { status: 'VOID' } });
    await audit({ tenantId, userId: user.id, action: 'STATUS_CHANGE', entity: 'Invoice', entityId: id, meta: { invoiceNo: invoice.invoiceNo, to: 'VOID' }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) {
    return handleApiError(e);
  }
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}
