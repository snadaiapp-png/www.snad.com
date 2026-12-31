import { NextRequest } from 'next/server';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { ok, fail, parseBody, handleApiError, paginationParams } from '@/lib/api/http';
import { requirePermission, clientIp, resolveStoreTenantId } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { buildQuoteItems, saveQuoteVersion, transitionQuote, sweepExpiredQuotes } from '@/lib/commerce/quote-engine';
import { nextDocNumberWith, recordAllocation } from '@/lib/numbering';

// Quotations (Admin → Store → Quotations) + public quote requests inbox.
async function GET_impl(req: NextRequest) {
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

async function PATCH_impl(req: NextRequest) {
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

async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('quote.create');
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const { fromRequestId, status } = parsed.data;
    const tenantId = await resolveStoreTenantId(user);
    const request = await prisma.quoteRequest.findFirst({ where: { id: fromRequestId, tenantId } });
    if (!request) return fail(404, 'REQUEST_NOT_FOUND');
    if (request.quotationId) return fail(409, 'ALREADY_CONVERTED');
    // Server-side pricing recompute happens OUTSIDE the conversion claim —
    // no numbering work is done until the claim holds.
    const payload = JSON.parse(request.payload) as { items: { productId: string; qty: number; trainingOptionId?: string }[]; notes?: string; budget?: number };
    const built = await buildQuoteItems(tenantId, payload.items.map((i) => ({ productId: i.productId, qty: i.qty, trainingOptionId: i.trainingOptionId ?? null })));

    // NB-1 (owner-authorized targeted closure): the conversion is claimed
    // ATOMICALLY and the number comes from the PROTECTED CENTRAL LEDGER.
    //
    // Previously this path numbered quotations with a local count()-based
    // generator (`prisma.quotation.count({where:{tenantId}}) + 2080`), which
    // bypassed the NumberLedger, the advisory-lock serialization, DocCounter,
    // the scope gate, the restore gate and the HWM. Under concurrency two
    // conversions computed the same number (P2002 → HTTP 500), deleting a
    // quotation lowered the count so historical numbers became re-issuable,
    // and issued numbers carried no ledger evidence (count/HWM divergence).
    //
    // Now the WHOLE conversion runs in ONE interactive transaction on ONE
    // connection:
    // - one transaction-scoped advisory lock per quote request serializes the
    //   check-then-claim (two concurrent conversions of the SAME request:
    //   the loser re-reads quotationId inside the lock → 409, no duplicate
    //   business document);
    // - the number is allocated by the RF-2 SECURITY DEFINER allocator
    //   (allocate_doc_number) THROUGH THE TRANSACTION CLIENT — the allocator
    //   takes its per-scope advisory lock first (fixed lock order: request →
    //   scope; no reverse nesting anywhere → deadlock-free) and its counter
    //   increment + NumberLedger insert + HWM advance JOIN this transaction,
    //   so quotation.create + quoteRequest CONVERTED claim + counter + ledger
    //   commit or roll back together: no partial commit, no orphan document,
    //   and a failed conversion leaves NO burned number (nothing was written);
    // - restore gate + scope verdict are enforced (evaluateRestoreGate with
    //   the ref-before-DB ordering contract) — a rolled-back database refuses
    //   this path exactly like every other allocation path;
    // - the external monotonic reference is raised AFTER commit only
    //   (recordAllocation) — never for a rolled-back allocation.
    const claimed = await prisma.$transaction(async (tx) => {
      // pg_advisory_xact_lock returns void, which Prisma cannot deserialize —
      // wrap in IS NULL (the lock is taken by evaluating the call either way).
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('sanad-quote-convert:' || ${request.id}::text)) IS NULL AS lock_acquired`;
      const fresh = await tx.quoteRequest.findUnique({ where: { id: request.id } });
      if (!fresh || fresh.tenantId !== tenantId) return { ok: false as const, code: 'REQUEST_NOT_FOUND' as const };
      if (fresh.quotationId) return { ok: false as const, code: 'ALREADY_CONVERTED' as const };
      const alloc = await nextDocNumberWith(tx, tenantId, 'quote');
      const quote = await tx.quotation.create({
        data: {
          tenantId, quoteNo: alloc.number, version: 1, status,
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
      await tx.quoteRequest.update({ where: { id: request.id }, data: { status: 'CONVERTED', quotationId: quote.id } });
      return { ok: true as const, quote, quoteNo: alloc.number, seq: alloc.seq };
    }, { timeout: 30_000, maxWait: 10_000 });
    if (!claimed.ok) return fail(claimed.code === 'REQUEST_NOT_FOUND' ? 404 : 409, claimed.code);
    // committed: now raise the external monotonic restore-gate reference
    // (ORDER 17-R §07: awaited so a frozen serverless instance cannot skip it)
    await recordAllocation('quote', tenantId, claimed.seq, claimed.quoteNo);
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'Quotation', entityId: claimed.quote.id, meta: { quoteNo: claimed.quoteNo, fromRequest: request.requestId, numbering: 'ledger-allocator' }, ip: clientIp(req) });
    return ok(claimed.quote, 201);
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
