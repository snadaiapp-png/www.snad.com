import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { storeTenantBySlug } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { createQuoteRequest } from '@/lib/commerce/quote-engine';
import { getStoreSettings } from '@/lib/commerce/appearance';
import { track, getTrackKey } from '@/lib/commerce/tracking';
import { stripTags } from '@/lib/rich-text';

// Public quote request (§23) — from a product, the cart, the assistant or a
// smart request. Creates a request intent with a unique reference; the actual
// quotation document is produced by the admin (existing QT-xxxx convention).
const schema = z.object({
  slug: z.string().min(1),
  source: z.enum(['PRODUCT', 'CART', 'ASSISTANT', 'SMART_REQUEST']).default('PRODUCT'),
  items: z.array(z.object({
    productId: z.string().min(1),
    qty: z.number().int().min(1).max(999),
    trainingOptionId: z.string().optional().nullable(),
  })).min(1).max(20),
  customer: z.object({
    name: z.string().min(2).max(120),
    company: z.string().max(120).optional().or(z.literal('')),
    email: z.string().email().max(190).optional().or(z.literal('')),
    phone: z.string().min(7).max(30).optional().or(z.literal('')),
    city: z.string().max(60).optional().or(z.literal('')),
    country: z.string().max(2).optional().or(z.literal('')),
  }),
  notes: z.string().max(500).optional().or(z.literal('')),
  budget: z.number().positive().max(10000000).optional().nullable(),
});

async function POST_impl(req: NextRequest) {
  try {
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const tenant = await storeTenantBySlug(d.slug);
    if (!tenant || tenant.status !== 'ACTIVE' || !tenant.storefrontEnabled) return fail(404, 'STORE_NOT_AVAILABLE');
    // V4.1 §3 — RFQ feature flag gates the whole quote-request path
    const settings = await getStoreSettings(tenant.id);
    if (!settings.rfqEnabled) return fail(403, 'RFQ_DISABLED');
    if (!d.customer.email && !d.customer.phone) return fail(422, 'CONTACT_REQUIRED');

    try {
      const qr = await createQuoteRequest({
        tenantId: tenant.id,
        source: d.source,
        items: d.items.map((i) => ({ productId: i.productId, qty: i.qty, trainingOptionId: i.trainingOptionId ?? null })),
        customer: {
          name: d.customer.name, company: d.customer.company || undefined,
          email: d.customer.email || undefined, phone: d.customer.phone || undefined,
          city: d.customer.city || undefined, country: d.customer.country || undefined,
        },
        notes: d.notes ? stripTags(d.notes).replace(/\s+/g, ' ').trim().slice(0, 500) || undefined : undefined,
        budget: d.budget ?? null,
      });
      const sessionKey = await getTrackKey();
      await track(tenant.id, 'quote_requested', { sessionKey, productId: d.items[0]?.productId ?? null, meta: { requestId: qr.requestId, source: d.source } });
      await prisma.notification.create({
        data: {
          tenantId: tenant.id, type: 'LEAD',
          titleAr: `طلب عرض سعر جديد ${qr.requestId}`, titleEn: `New quote request ${qr.requestId}`,
          bodyAr: `من ${d.customer.name} — ${d.items.length} عنصر`, bodyEn: `From ${d.customer.name} — ${d.items.length} item(s)`,
          link: '/quotations',
        },
      });
      return ok({ requestId: qr.requestId, status: qr.status }, 201);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ERROR';
      if (msg === 'NO_VALID_PRODUCTS') return fail(422, 'NO_VALID_PRODUCTS');
      if (msg === 'ITEMS_REQUIRED') return fail(422, 'ITEMS_REQUIRED');
      throw err;
    }
  } catch (e) {
    return handleApiError(e);
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
