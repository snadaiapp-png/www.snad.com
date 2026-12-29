import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { nextDocNumber } from '@/lib/numbering';

type Ctx = { params: Promise<{ id: string }> };

async function GET_impl(_req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('quotations.view');
    const { id } = await ctx.params;
    const quotation = await prisma.quotation.findFirst({
      where: { id, tenantId: user.tenantId! },
      select: {
        id: true, quoteNo: true, status: true, subtotal: true, tax: true, total: true,
        validUntil: true, createdAt: true,
        customer: { select: { id: true, name: true, email: true, phone: true } },
        lead: { select: { id: true, name: true } },
        opportunity: { select: { id: true, title: true, stage: true } },
        items: { select: { id: true, qty: true, unitPrice: true, product: { select: { id: true, sku: true, nameAr: true, nameEn: true, price: true } } } },
      },
    });
    if (!quotation) return fail(404, 'NOT_FOUND');
    return ok(quotation);
  } catch (e) {
    return handleApiError(e);
  }
}

const patchSchema = z.object({ action: z.enum(['send', 'accept', 'reject', 'convert']) });

async function PATCH_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('quotations.manage');
    const tenantId = user.tenantId!;
    const { id } = await ctx.params;
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { action } = parsed.data;

    const quotation = await prisma.quotation.findFirst({ where: { id, tenantId } });
    if (!quotation) return fail(404, 'NOT_FOUND');

    if (action === 'send') {
      if (quotation.status !== 'DRAFT') return fail(409, 'ONLY_DRAFT_SENDABLE');
      const updated = await prisma.quotation.update({ where: { id }, data: { status: 'SENT' } });
      await audit({ tenantId, userId: user.id, action: 'STATUS_CHANGE', entity: 'Quotation', entityId: id, meta: { from: 'DRAFT', to: 'SENT' }, ip: clientIp(req) });
      return ok(updated);
    }
    if (action === 'accept' || action === 'reject') {
      if (quotation.status !== 'SENT') return fail(409, 'ONLY_SENT_DECIDABLE');
      const updated = await prisma.quotation.update({ where: { id }, data: { status: action === 'accept' ? 'ACCEPTED' : 'REJECTED' } });
      if (action === 'accept' && quotation.opportunityId) {
        await prisma.opportunity.update({ where: { id: quotation.opportunityId }, data: { stage: 'WON', probability: 100 } }).catch(() => null);
      }
      await audit({ tenantId, userId: user.id, action: 'STATUS_CHANGE', entity: 'Quotation', entityId: id, meta: { to: updated.status }, ip: clientIp(req) });
      return ok(updated);
    }

    // convert → invoice (accepted quotations only)
    if (quotation.status !== 'ACCEPTED') return fail(409, 'ONLY_ACCEPTED_CONVERTIBLE');
    const existing = await prisma.invoice.findFirst({ where: { quotationId: id, tenantId } });
    if (existing) return fail(409, 'ALREADY_INVOICED');
    const invoiceNo = await nextDocNumber(tenantId, 'invoice');
    const invoice = await prisma.invoice.create({
      data: {
        tenantId, invoiceNo, quotationId: id, customerId: quotation.customerId,
        status: 'UNPAID', total: quotation.total, dueDate: new Date(Date.now() + 20 * 86400000),
      },
    });
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'Invoice', entityId: invoice.id, meta: { invoiceNo, fromQuote: quotation.quoteNo, total: invoice.total }, ip: clientIp(req) });
    return ok(invoice, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}
