import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { requirePermission, clientIp, resolveStoreTenantId } from '@/lib/auth/session';
import { audit } from '@/lib/audit';

// Carts (active) + Abandoned carts (§28) — no automated marketing without valid consent.
async function GET_impl(req: NextRequest) {
  try {
    const user = await requirePermission('store.read');
    const tenantId = await resolveStoreTenantId(user, new URL(req.url));
    const url = new URL(req.url);
    const kind = url.searchParams.get('kind') ?? 'active';
    if (kind === 'abandoned') {
      const staleCutoff = new Date(Date.now() - 24 * 3600000);
      const carts = await prisma.cart.findMany({
        where: { tenantId, OR: [{ status: 'ABANDONED' }, { status: 'ACTIVE', lastActivityAt: { lt: staleCutoff } }], items: { some: {} } },
        include: { items: { include: { product: { select: { nameAr: true, nameEn: true, price: true, slug: true } } } } },
        orderBy: { lastActivityAt: 'desc' },
        take: 100,
      });
      return ok({ carts: carts.map((c) => ({
        id: c.id, cartKey: c.cartKey, status: c.status, displayCurrency: c.displayCurrency,
        lastActivityAt: c.lastActivityAt, createdAt: c.createdAt, note: c.note, couponCode: c.couponCode,
        items: c.items.map((i) => ({ nameAr: i.product.nameAr, nameEn: i.product.nameEn, slug: i.product.slug, qty: i.qty, price: i.product.price })),
        valueSAR: Math.round(c.items.reduce((s, i) => s + i.product.price * i.qty, 0) * 100) / 100,
      })) });
    }
    const carts = await prisma.cart.findMany({
      where: { tenantId, status: 'ACTIVE', items: { some: {} } },
      include: { items: { include: { product: { select: { nameAr: true, nameEn: true, price: true } } } } },
      orderBy: { lastActivityAt: 'desc' },
      take: 100,
    });
    return ok({ carts: carts.map((c) => ({
      id: c.id, cartKey: c.cartKey, status: c.status, lastActivityAt: c.lastActivityAt,
      items: c.items.map((i) => ({ nameAr: i.product.nameAr, nameEn: i.product.nameEn, qty: i.qty, price: i.product.price })),
      valueSAR: Math.round(c.items.reduce((s, i) => s + i.product.price * i.qty, 0) * 100) / 100,
    })) });
  } catch (e) { return handleApiError(e); }
}

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requirePermission('order.read');
    const parsed = await parseBody(req, z.object({ id: z.string().min(1), status: z.enum(['ACTIVE', 'ABANDONED', 'CONVERTED']) }));
    if ('response' in parsed) return parsed.response;
    const tenantId = await resolveStoreTenantId(user);
    const cart = await prisma.cart.findFirst({ where: { id: parsed.data.id, tenantId } });
    if (!cart) return fail(404, 'NOT_FOUND');
    const updated = await prisma.cart.update({ where: { id: cart.id }, data: { status: parsed.data.status } });
    await audit({ tenantId, userId: user.id, action: 'STATUS_CHANGE', entity: 'Cart', entityId: cart.id, meta: { oldValue: { status: cart.status }, newValue: { status: parsed.data.status }, recoveryNote: 'No automated WhatsApp/Email marketing is sent without valid consent.' }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}
