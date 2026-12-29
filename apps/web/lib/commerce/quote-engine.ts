/**
 * SNAD — Quotation Engine (§23-26).
 * Public request intent → QuoteRequest (SN-Q-YYYY-###### per the specified
 * convention) → admin builds a Quotation document (project convention QT-xxxx
 * via nextDocNumber). Sent quotes are NEVER mutated in place: editing creates
 * a new version (V2, V3…) with full history in EntityVersion.
 */
import { prisma } from '@/lib/db';
import type { PrismaClient } from '@prisma/client';
import { nextDocNumber, nextRequestSequence } from '@/lib/numbering';
import { evaluateCoupon, computeTotals, resolveProductPrice, round2 } from './pricing-engine';
import { randomBytes } from 'node:crypto';

export const QUOTE_TRANSITIONS: Record<string, string[]> = {
  REQUESTED: ['UNDER_REVIEW', 'DRAFT', 'ARCHIVED'],
  UNDER_REVIEW: ['DRAFT', 'APPROVED', 'ARCHIVED'],
  DRAFT: ['UNDER_REVIEW', 'APPROVED', 'ARCHIVED'],
  APPROVED: ['SENT', 'DRAFT'],
  SENT: ['VIEWED', 'ACCEPTED', 'REJECTED', 'EXPIRED'],
  VIEWED: ['ACCEPTED', 'REJECTED', 'EXPIRED'],
  ACCEPTED: [],
  REJECTED: [],
  EXPIRED: [],
};

export async function nextRequestNumber(): Promise<string> {
  // V4.1 D3 (owner-authorized remediation) — the requestId unique index is
  // GLOBAL (init migration :998), so the atomic sequence is GLOBAL per year
  // via the approved DocCounter primitive (see numbering.ts
  // nextRequestSequence). Replaces the racy count()+1 scheme (defect D3:
  // 17/20 HTTP 500 P2002 under parallel public quote requests).
  const year = new Date().getFullYear();
  const seq = await nextRequestSequence(year);
  return `SN-Q-${year}-${String(seq).padStart(6, '0')}`;
}

export type QuoteRequestInput = {
  tenantId: string;
  source: 'PRODUCT' | 'CART' | 'ASSISTANT' | 'SMART_REQUEST';
  items: { productId: string; qty: number; trainingOptionId?: string | null }[];
  customer: { name: string; company?: string; email?: string; phone?: string; city?: string; country?: string };
  notes?: string;
  budget?: number | null;
};

/** Public quote request — validates products exist (never invents), server prices only. */
export async function createQuoteRequest(input: QuoteRequestInput) {
  if (input.items.length === 0) throw new Error('ITEMS_REQUIRED');
  const ids = [...new Set(input.items.map((i) => i.productId))];
  const products = await prisma.product.findMany({ where: { tenantId: input.tenantId, id: { in: ids }, status: 'ACTIVE' }, select: { id: true } });
  const validIds = new Set(products.map((p) => p.id));
  const items = input.items.filter((i) => validIds.has(i.productId));
  if (items.length === 0) throw new Error('NO_VALID_PRODUCTS');

  const requestId = await nextRequestNumber();
  const qr = await prisma.quoteRequest.create({
    data: {
      tenantId: input.tenantId,
      requestId,
      name: input.customer.name.slice(0, 120),
      company: input.customer.company?.slice(0, 120) || null,
      email: input.customer.email?.slice(0, 190) || null,
      phone: input.customer.phone?.slice(0, 30) || null,
      city: input.customer.city?.slice(0, 60) || null,
      country: input.customer.country?.slice(0, 2).toUpperCase() || null,
      source: input.source,
      payload: JSON.stringify({ items, notes: input.notes?.slice(0, 500) ?? '', budget: input.budget ?? null }),
    },
  });
  return qr;
}

export type AdminQuoteItemInput = { productId: string; qty: number; unitDiscount?: number; trainingOptionId?: string | null };

/**
 * Recompute quote totals server-side from real products/prices (admin may set
 * a per-line discount within authority; totals are NEVER taken from the client).
 */
export async function buildQuoteItems(tenantId: string, items: AdminQuoteItemInput[], couponCode?: string | null) {
  const ids = [...new Set(items.map((i) => i.productId))];
  const products = await prisma.product.findMany({ where: { tenantId, id: { in: ids } }, include: { category: { select: { nameAr: true } } } });
  const byId = new Map(products.map((p) => [p.id, p]));
  const lines: { productId: string; qty: number; unitPrice: number; nameAr: string; nameEn: string | null; sku: string; discount: number; trainingName: string | null; trainingPrice: number; vatRate: number }[] = [];
  const maxDiscountPct = 0.2; // authority guard: line discounts above 20% are capped at every layer
  for (const it of items) {
    const p = byId.get(it.productId);
    if (!p) continue;
    const resolved = await resolveProductPrice(p);
    const training = it.trainingOptionId
      ? await prisma.trainingOption.findFirst({ where: { id: it.trainingOptionId, tenantId, active: true } })
      : null;
    lines.push({
      productId: p.id, qty: Math.max(1, Math.min(999, it.qty)),
      unitPrice: resolved.effectivePrice,
      nameAr: p.nameAr, nameEn: p.nameEn, sku: p.sku,
      discount: round2(Math.max(0, Math.min(it.unitDiscount ?? 0, round2(resolved.effectivePrice * maxDiscountPct)))),
      trainingName: training?.nameAr ?? null,
      trainingPrice: training?.price ?? 0,
      vatRate: p.vatRate,
    });
  }
  const subtotal = round2(lines.reduce((s, l) => s + (l.unitPrice - l.discount) * l.qty, 0));
  const trainingCost = round2(lines.reduce((s, l) => s + l.trainingPrice * l.qty, 0));
  const coupon = couponCode ? await evaluateCoupon(tenantId, couponCode, subtotal) : null;
  const couponDiscount = coupon && coupon.ok ? coupon.discount : 0;
  const totals = computeTotals(
    lines.map((l) => ({ unitPrice: l.unitPrice - l.discount, qty: l.qty, vatRate: l.vatRate, trainingPrice: l.trainingPrice })),
    couponDiscount, 0,
  );
  return { lines, subtotal: totals.subtotal, trainingCost: totals.trainingCost, discount: round2(couponDiscount + lines.reduce((s, l) => s + l.discount * l.qty, 0)), vat: totals.vat, total: totals.total, couponOk: coupon?.ok ?? false, couponReason: coupon && !coupon.ok ? coupon.reason : null };
}

/** Admin edit → new version when the quote was already SENT/VIEWED (§26). */
export async function saveQuoteVersion(params: {
  tenantId: string; actorId: string; actorName: string;
  quoteId: string;
  items?: AdminQuoteItemInput[];
  header?: Partial<{ validUntil: Date | null; notes: string | null; internalNotes: string | null; termsAr: string | null; termsEn: string | null; customerName: string | null; company: string | null; email: string | null; phone: string | null; city: string | null; currency: string; shippingCost: number }>;
  couponCode?: string | null;
}) {
  const prev = await prisma.quotation.findFirst({ where: { id: params.quoteId, tenantId: params.tenantId }, include: { items: true } });
  if (!prev) throw new Error('QUOTE_NOT_FOUND');

  const items = params.items && params.items.length > 0 ? params.items : prev.items.map((i) => ({ productId: i.productId, qty: i.qty, trainingOptionId: null }));
  const built = await buildQuoteItems(params.tenantId, items, params.couponCode ?? prev.couponCode);

  const createVersion = ['SENT', 'VIEWED', 'ACCEPTED', 'REJECTED', 'EXPIRED'].includes(prev.status);
  const maxDiscountPct = 0.2; // authority guard: line discounts above 20% need SUPER approval — enforced as hard cap
  const cappedLines = built.lines.map((l) => ({
    ...l,
    discount: round2(Math.min(l.discount, round2(l.unitPrice * maxDiscountPct))),
  }));

  const data = {
    tenantId: params.tenantId,
    quoteNo: prev.quoteNo,
    customerId: prev.customerId,
    leadId: prev.leadId,
    opportunityId: prev.opportunityId,
    status: prev.status === 'REQUESTED' ? 'UNDER_REVIEW' : prev.status === 'APPROVED' ? 'APPROVED' : 'DRAFT',
    source: prev.source,
    customerName: params.header?.customerName ?? prev.customerName,
    company: params.header?.company ?? prev.company,
    email: params.header?.email ?? prev.email,
    phone: params.header?.phone ?? prev.phone,
    city: params.header?.city ?? prev.city,
    currency: params.header?.currency ?? prev.currency,
    subtotal: round2(cappedLines.reduce((s, l) => s + (l.unitPrice - l.discount) * l.qty, 0)),
    discount: params.couponCode || prev.couponCode ? built.discount : round2(cappedLines.reduce((s, l) => s + l.discount * l.qty, 0)),
    couponCode: params.couponCode ?? prev.couponCode,
    shippingCost: params.header?.shippingCost ?? prev.shippingCost,
    trainingCost: built.trainingCost,
    tax: built.vat,
    total: round2(built.total - (params.header?.shippingCost ?? prev.shippingCost) + (params.header?.shippingCost ?? prev.shippingCost)),
    notes: params.header?.notes ?? prev.notes,
    internalNotes: params.header?.internalNotes ?? prev.internalNotes,
    termsAr: params.header?.termsAr ?? prev.termsAr,
    termsEn: params.header?.termsEn ?? prev.termsEn,
    validUntil: params.header?.validUntil !== undefined ? params.header.validUntil : prev.validUntil,
  };

  if (!createVersion) {
    await prisma.quotationItem.deleteMany({ where: { quotationId: prev.id } });
    const updated = await prisma.quotation.update({
      where: { id: prev.id },
      data: {
        ...data,
        items: { create: cappedLines.map((l) => ({ productId: l.productId, qty: l.qty, unitPrice: l.unitPrice, nameAr: l.nameAr, nameEn: l.nameEn, sku: l.sku, discount: l.discount, trainingName: l.trainingName, trainingPrice: l.trainingPrice })) },
      },
    });
    return { quotation: updated, newVersion: false };
  }

  // New version — the previous one stays immutable for audit
  const version = prev.version + 1;
  const created = await prisma.quotation.create({
    data: {
      ...data,
      version,
      rootId: prev.rootId ?? (prev.version === 1 ? prev.id : prev.rootId),
      status: 'DRAFT',
      items: { create: cappedLines.map((l) => ({ productId: l.productId, qty: l.qty, unitPrice: l.unitPrice, nameAr: l.nameAr, nameEn: l.nameEn, sku: l.sku, discount: l.discount, trainingName: l.trainingName, trainingPrice: l.trainingPrice })) },
    },
  });
  return { quotation: created, newVersion: true, previousId: prev.id };
}

export async function transitionQuote(tenantId: string, quoteId: string, next: string, db: PrismaClient = prisma): Promise<{ ok: boolean; reason?: string }> {
  const q = await db.quotation.findFirst({ where: { id: quoteId, tenantId } });
  if (!q) return { ok: false, reason: 'QUOTE_NOT_FOUND' };
  const allowed = QUOTE_TRANSITIONS[q.status] ?? [];
  if (!allowed.includes(next)) return { ok: false, reason: `INVALID_TRANSITION:${q.status}->${next}` };
  const patch: Record<string, unknown> = { status: next };
  if (next === 'SENT') { patch.sentAt = new Date(); patch.shareToken = randomBytes(16).toString('hex'); }
  if (next === 'VIEWED') patch.viewedAt = new Date();
  await db.quotation.update({ where: { id: quoteId }, data: patch });
  return { ok: true };
}

/** Sweep expired quotes (validUntil passed) — honest state machine. */
export async function sweepExpiredQuotes(tenantId: string): Promise<number> {
  const r = await prisma.quotation.updateMany({
    where: { tenantId, status: { in: ['SENT', 'VIEWED'] }, validUntil: { lt: new Date() } },
    data: { status: 'EXPIRED' },
  });
  return r.count;
}
