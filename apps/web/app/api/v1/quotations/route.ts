import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError, paginationParams } from '@/lib/api/http';
import { nextDocNumber } from '@/lib/numbering';
import { calcTotals } from '@/lib/format';

async function GET_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('quotations.view');
    const tenantId = user.tenantId!;
    const url = new URL(req.url);
    const q = url.searchParams.get('q')?.trim() ?? '';
    const status = url.searchParams.get('status') ?? '';
    const { skip, take, page, pageSize } = paginationParams(url);
    const where = {
      tenantId,
      ...(q ? { OR: [{ quoteNo: { contains: q, mode: 'insensitive' as const } }, { customer: { name: { contains: q, mode: 'insensitive' as const } } }] } : {}),
      ...(status ? { status } : {}),
    };
    const [rows, count] = await Promise.all([
      prisma.quotation.findMany({
        where, orderBy: { createdAt: 'desc' }, skip, take,
        select: {
          id: true, quoteNo: true, status: true, subtotal: true, tax: true, total: true,
          validUntil: true, createdAt: true,
          customer: { select: { id: true, name: true } },
          opportunity: { select: { id: true, title: true } },
          _count: { select: { items: true } },
        },
      }),
      prisma.quotation.count({ where }),
    ]);
    return ok({ items: rows, page, pageSize, total: count });
  } catch (e) {
    return handleApiError(e);
  }
}

const itemSchema = z.object({ productId: z.string().min(1), qty: z.number().int().positive().max(10000) });
const createSchema = z.object({
  customerId: z.string().min(1).optional().or(z.literal('')),
  leadId: z.string().optional().or(z.literal('')),
  opportunityId: z.string().optional().or(z.literal('')),
  items: z.array(itemSchema).min(1).max(50),
  validDays: z.number().int().min(1).max(120).optional().default(14),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('quotations.manage');
    const tenantId = user.tenantId!;
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;

    const products = await prisma.product.findMany({
      where: { tenantId, id: { in: d.items.map((i) => i.productId) }, status: { in: ['ACTIVE', 'DRAFT'] } },
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    for (const it of d.items) {
      if (!byId.has(it.productId)) return fail(422, 'PRODUCT_NOT_FOUND');
    }
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    const subtotal = d.items.reduce((s, it) => s + byId.get(it.productId)!.price * it.qty, 0);
    const totals = calcTotals(subtotal, tenant?.taxRate ?? 0.15);
    const quoteNo = await nextDocNumber(tenantId, 'quote');

    const validDays = d.validDays ?? 14;
    const quotation = await prisma.quotation.create({
      data: {
        tenantId, quoteNo,
        customerId: d.customerId || null, leadId: d.leadId || null, opportunityId: d.opportunityId || null,
        status: 'DRAFT', subtotal: totals.subtotal, tax: totals.tax, total: totals.total,
        validUntil: new Date(Date.now() + validDays * 86400000),
        items: { create: d.items.map((it) => ({ productId: it.productId, qty: it.qty, unitPrice: byId.get(it.productId)!.price })) },
      },
      include: { items: true },
    });
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'Quotation', entityId: quotation.id, meta: { quoteNo, total: totals.total }, ip: clientIp(req) });
    return ok(quotation, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
