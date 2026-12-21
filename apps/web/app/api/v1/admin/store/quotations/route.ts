import { NextRequest } from 'next/server';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { ok, fail, parseBody, handleApiError, paginationParams } from '@/lib/api/http';
import { requirePermission, clientIp, resolveStoreTenantId } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { buildQuoteItems, saveQuoteVersion, transitionQuote, sweepExpiredQuotes } from '@/lib/commerce/quote-engine';

// Quotations (Admin → Store → Quotations) + public quote requests inbox.
export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('store.read');
    const tenantId = await resolveStoreTenantId(user, new URL(req.url));
    const url = new URL(req.url);
    const kind = url.searchParams.get('kind') ?? 'documents';
    const status = url.searchParams.get('status') ?? '';
    const { skip, take, page, pageSize } = paginationParams(url, 20);
    await sweepExpiredQuotes(tenantId);
    if (kind === 'requests') {
      const where = { tenantId, ...(status ? { status } : {}) };
      const [items, total] = await Promise.all([
        prisma.quoteRequest.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
        prisma.quoteRequest.count({ where }),
      ]);
      return ok({ items: items.map((r) => ({ ...r, payload: JSON.parse(r.payload) })), total, page, pageSize });
    }
    const where = { tenantId, ...(status ? { status } : {}) };
    const [items, total] = await Promise.all([
      prisma.quotation.findMany({
        where, orderBy: { createdAt: 'desc' }, skip, take,
        include: { items: { include: { product: { select: { nameAr: true, nameEn: true, sku: true } } } }, customer: { select: { name: true } } },
      }),
      prisma.quotation.count({ where }),
    ]);
    // Self-healing: SENT/VIEWED/ACCEPTED quotes must always carry a share token
    // (customer print/PDF link). Quotes seeded/imported without one get one lazily.
    const missing = items.filter((q) => !q.shareToken && ['SENT', 'VIEWED', 'ACCEPTED'].includes(q.status));
    if (missing.length > 0) {
      await Promise.all(
        missing.map((q) =>
          prisma.quotation.update({ where: { id: q.id }, data: { shareToken: randomBytes(16).toString('hex') } })
        )
      );
      const refreshed = await prisma.quotation.findMany({
        where: { id: { in: missing.map((q) => q.id) } },
        select: { id: true, shareToken: true },
      });
      const tokMap = new Map(refreshed.map((r) => [r.id, r.shareToken]));
      for (const q of missing) q.shareToken = tokMap.get(q.id) ?? null;
    }
    return ok({ items, total, page, pageSize });
  } catch (e) { return handleApiError(e); }
}

const patchSchema = z.object({
  id: z.string().min(1),
  items: z.array(z.object({
    productId: z.string().min(1),
    qty: z.number().int().min(1).max(999),
    unitDiscount: z.number().nonnegative().optional(),
    trainingOptionId: z.string().optional().nullable(),
  })).max(30).optional(),
  header: z.object({
    customerName: z.string().max(120).optional().nullable(),
    company: z.string().max(120).optional().nullable(),
    email: z.string().max(190).optional().nullable(),
    phone: z.string().max(30).optional().nullable(),
    city: z.string().max(60).optional().nullable(),
    currency: z.string().length(3).optional(),
    validUntil: z.string().optional().nullable(),
    notes: z.string().max(500).optional().nullable(),
    internalNotes: z.string().max(500).optional().nullable(),
    termsAr: z.string().max(2000).optional().nullable(),
    termsEn: z.string().max(2000).optional().nullable(),
    shippingCost: z.number().nonnegative().optional(),
  }).optional(),
  couponCode: z.string().max(30).optional().nullable(),
  status: z.enum(['REQUESTED', 'UNDER_REVIEW', 'DRAFT', 'APPROVED', 'SENT', 'VIEWED', 'ACCEPTED', 'REJECTED', 'EXPIRED']).optional(),
  action: z.enum(['transition', 'edit']).optional().default('edit'),
});

export async function PATCH(req: NextRequest) {
  try {
    const user = await requirePermission('store.read');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { id, items, header, couponCode, status, action } = parsed.data;
    const tenantId = await resolveStoreTenantId(user);
    const existing = await prisma.quotation.findFirst({ where: { id, tenantId }, include: { items: true } });
    if (!existing) return fail(404, 'NOT_FOUND');

    if (action === 'transition' && status) {
      const needsApprove = status === 'SENT' || status === 'APPROVED';
      if (needsApprove) await requirePermission('quote.approve');
      const result = await transitionQuote(tenantId, id, status);
      if (!result.ok) return fail(422, result.reason ?? 'INVALID_TRANSITION');
      await audit({ tenantId, userId: user.id, action: 'STATUS_CHANGE', entity: 'Quotation', entityId: id, meta: { quoteNo: existing.quoteNo, version: existing.version, oldValue: { status: existing.status }, newValue: { status } }, ip: clientIp(req) });
      const updated = await prisma.quotation.findUnique({ where: { id }, include: { items: true } });
      return ok(updated);
    }

    // edit — sent/viewed quotes get a NEW version (V2, V3…) per §26
    await requirePermission('quote.create');
    const validUntil = header?.validUntil ? new Date(header.validUntil) : undefined;
    const result = await saveQuoteVersion({
      tenantId, actorId: user.id, actorName: user.name,
      quoteId: id,
      items: items?.map((i) => ({ productId: i.productId, qty: i.qty, unitDiscount: i.unitDiscount, trainingOptionId: i.trainingOptionId ?? null })),
      header: header ? {
        ...header,
        validUntil: validUntil !== undefined ? (Number.isNaN(validUntil.getTime()) ? null : validUntil) : undefined,
        notes: header.notes ?? undefined,
        internalNotes: header.internalNotes ?? undefined,
        termsAr: header.termsAr ?? undefined,
        termsEn: header.termsEn ?? undefined,
        customerName: header.customerName ?? undefined,
        company: header.company ?? undefined,
        email: header.email ?? undefined,
        phone: header.phone ?? undefined,
        city: header.city ?? undefined,
        currency: header.currency ?? undefined,
        shippingCost: header.shippingCost ?? undefined,
      } : undefined,
      couponCode: couponCode ?? null,
    });
    await audit({
      tenantId, userId: user.id, action: 'UPDATE', entity: 'Quotation', entityId: result.quotation.id,
      meta: { quoteNo: existing.quoteNo, newVersion: result.newVersion, previousVersion: existing.version, newVersionNo: result.quotation.version, serverRecalculated: true },
      ip: clientIp(req),
    });
    return ok(result);
  } catch (e) { return handleApiError(e); }
}

// Build a quote document from a public quote request (one click → QT-xxxx)
const createSchema = z.object({
  fromRequestId: z.string().min(1),
  status: z.enum(['DRAFT', 'APPROVED']).optional().default('DRAFT'),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('quote.create');
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const { fromRequestId, status } = parsed.data;
    const tenantId = await resolveStoreTenantId(user);
    const request = await prisma.quoteRequest.findFirst({ where: { id: fromRequestId, tenantId } });
    if (!request) return fail(404, 'REQUEST_NOT_FOUND');
    if (request.quotationId) return fail(409, 'ALREADY_CONVERTED');
    const payload = JSON.parse(request.payload) as { items: { productId: string; qty: number; trainingOptionId?: string }[]; notes?: string; budget?: number };
    const built = await buildQuoteItems(tenantId, payload.items.map((i) => ({ productId: i.productId, qty: i.qty, trainingOptionId: i.trainingOptionId ?? null })));
    const quoteNo = await nextQuoteNo(tenantId);
    const quote = await prisma.quotation.create({
      data: {
        tenantId, quoteNo, version: 1, status,
        source: request.source === 'CART' ? 'CART' : request.source === 'SMART_REQUEST' ? 'SMART_REQUEST' : request.source === 'ASSISTANT' ? 'ASSISTANT' : 'STORE',
        customerName: request.name, company: request.company, email: request.email, phone: request.phone, city: request.city, country: request.country,
        currency: 'SAR',
        subtotal: built.subtotal, discount: built.discount, tax: built.vat, total: built.total,
        trainingCost: built.trainingCost,
        notes: payload.notes ?? null,
        requestedAt: request.createdAt,
        items: { create: built.lines.map((l) => ({ productId: l.productId, qty: l.qty, unitPrice: l.unitPrice, nameAr: l.nameAr, nameEn: l.nameEn, sku: l.sku, discount: l.discount, trainingName: l.trainingName, trainingPrice: l.trainingPrice })) },
      },
    });
    await prisma.quoteRequest.update({ where: { id: request.id }, data: { status: 'CONVERTED', quotationId: quote.id } });
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'Quotation', entityId: quote.id, meta: { quoteNo, fromRequest: request.requestId }, ip: clientIp(req) });
    return ok(quote, 201);
  } catch (e) { return handleApiError(e); }
}

async function nextQuoteNo(tenantId: string): Promise<string> {
  const n = await prisma.quotation.count({ where: { tenantId } });
  return `QT-${2080 + n}`;
}
