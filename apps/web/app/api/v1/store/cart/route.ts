import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { storeTenantBySlug } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { getCartKey } from '@/lib/store/cart';
import { resolveProductPrice, computeTotals, evaluateCoupon } from '@/lib/commerce/pricing-engine';
import { convertFromSAR, listCurrencies } from '@/lib/commerce/currency-engine';
import { track, getTrackKey } from '@/lib/commerce/tracking';

/** Ensure a Cart header row exists for the anonymous cart key. */
async function ensureCart(cartKey: string, tenantId: string) {
  let cart = await prisma.cart.findUnique({ where: { cartKey } });
  if (!cart) cart = await prisma.cart.create({ data: { cartKey, tenantId } });
  return cart;
}

async function cartView(cartKey: string, displayCurrency: string, currencyRows?: Awaited<ReturnType<typeof listCurrencies>>) {
  const currencyList = currencyRows ?? await listCurrencies();
  const cart = await prisma.cart.findUnique({ where: { cartKey } });
  const rows = await prisma.cartItem.findMany({
    where: { cartKey },
    orderBy: { createdAt: 'asc' },
    include: {
      product: { include: { category: { select: { nameAr: true, nameEn: true } }, images: { orderBy: { position: 'asc' } } } },
      trainingOption: true,
    },
  });
  const items = [];
  const lines: { unitPrice: number; qty: number; vatRate: number; trainingPrice: number }[] = [];
  for (const r of rows) {
    if (r.product.status !== 'ACTIVE') continue;
    const price = await resolveProductPrice(r.product);
    lines.push({ unitPrice: price.effectivePrice, qty: r.qty, vatRate: r.product.vatRate, trainingPrice: r.trainingOption?.price ?? 0 });
    items.push({
      id: r.id, productId: r.product.id, slug: r.product.slug, sku: r.product.sku,
      nameAr: r.product.nameAr, nameEn: r.product.nameEn,
      image: r.product.images.find((i) => i.isMain)?.url ?? r.product.images[0]?.url ?? null,
      qty: r.qty, stock: r.product.stock, availability: r.product.availability,
      quoteOnly: r.product.quoteOnly, productType: r.product.productType, weightKg: r.product.weightKg,
      unitPriceSAR: price.effectivePrice, basePriceSAR: price.basePrice,
      savingsSAR: price.savings, offerEndsAt: price.offerEndsAt,
      vatRate: r.product.vatRate,
      options: r.options ? JSON.parse(r.options) : null,
      training: r.trainingOption ? { id: r.trainingOption.id, nameAr: r.trainingOption.nameAr, nameEn: r.trainingOption.nameEn, price: r.trainingOption.price, deliveryMethod: r.trainingOption.deliveryMethod, durationHours: r.trainingOption.durationHours } : null,
    });
  }
  let coupon = null;
  let discount = 0;
  const cartRow = await prisma.cart.findUnique({ where: { cartKey } });
  if (cartRow?.couponCode) {
    const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.qty, 0);
    const evalRes = await evaluateCoupon(cartRow.tenantId, cartRow.couponCode, subtotal);
    if (evalRes.ok) { coupon = { code: evalRes.code, type: evalRes.type, value: evalRes.value }; discount = evalRes.discount; }
  }
  const totals = computeTotals(lines, discount, 0);
  const cur = currencyList.find((c) => c.code === displayCurrency) ?? currencyList[0];
  return {
    items,
    coupon,
    totalsSAR: totals,
    display: {
      currency: cur.code, symbol: cur.symbol,
      subtotal: convertFromSAR(totals.subtotal, cur), discount: convertFromSAR(totals.discount, cur),
      training: convertFromSAR(totals.trainingCost, cur), vat: convertFromSAR(totals.vat, cur),
      total: convertFromSAR(totals.total, cur),
      rateNote: cur.isBase ? null : `MANUAL rate — 1 ${cur.code} = ${cur.rateToBase} SAR`,
    },
    settlementCurrency: 'SAR',
    serverTime: new Date().toISOString(),
    status: cartRow?.status ?? 'ACTIVE',
    note: cartRow?.note ?? null,
  };
}

async function GET_impl(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const slug = url.searchParams.get('slug') ?? '';
    const tenant = await storeTenantBySlug(slug);
    if (!tenant || tenant.status !== 'ACTIVE') return fail(404, 'STORE_NOT_AVAILABLE');
    const cartKey = await getCartKey(slug);
    await ensureCart(cartKey, tenant.id);
    const displayCurrency = url.searchParams.get('currency') ?? 'SAR';
    return ok(await cartView(cartKey, displayCurrency));
  } catch (e) { return handleApiError(e); }
}

const addSchema = z.object({
  slug: z.string().min(1),
  productId: z.string().min(1),
  qty: z.number().int().min(1).max(999).default(1),
  trainingOptionId: z.string().optional().nullable(),
  options: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});

async function POST_impl(req: NextRequest) {
  try {
    const parsed = await parseBody(req, addSchema);
    if ('response' in parsed) return parsed.response;
    const { slug, productId } = parsed.data;
    const tenant = await storeTenantBySlug(slug);
    if (!tenant || tenant.status !== 'ACTIVE' || !tenant.storefrontEnabled) return fail(404, 'STORE_NOT_AVAILABLE');
    const product = await prisma.product.findFirst({ where: { id: productId, tenantId: tenant.id, status: 'ACTIVE' } });
    if (!product) return fail(404, 'PRODUCT_NOT_FOUND');
    if (product.availability === 'DISCONTINUED') return fail(422, 'PRODUCT_UNAVAILABLE');
    const qty = parsed.data.qty;
    if (product.productType === 'HARDWARE' && product.stock < qty) return fail(422, 'STOCK_INSUFFICIENT', { available: product.stock });
    if (parsed.data.trainingOptionId) {
      const t = await prisma.trainingOption.findFirst({ where: { id: parsed.data.trainingOptionId, tenantId: tenant.id, active: true, OR: [{ productId: product.id }, { productId: null }] } });
      if (!t) return fail(422, 'TRAINING_OPTION_INVALID');
    }
    const cartKey = await getCartKey(slug);
    const cart = await ensureCart(cartKey, tenant.id);
    const existing = await prisma.cartItem.findFirst({ where: { cartKey, productId, trainingOptionId: parsed.data.trainingOptionId ?? null } });
    if (existing) {
      const newQty = existing.qty + qty;
      if (product.productType === 'HARDWARE' && newQty > product.stock) return fail(422, 'STOCK_INSUFFICIENT', { available: product.stock });
      await prisma.cartItem.update({ where: { id: existing.id }, data: { qty: newQty, options: parsed.data.options ? JSON.stringify(parsed.data.options) : existing.options } });
    } else {
      await prisma.cartItem.create({
        data: { cartKey, cartId: cart.id, tenantId: tenant.id, productId, qty, trainingOptionId: parsed.data.trainingOptionId ?? null, options: parsed.data.options ? JSON.stringify(parsed.data.options) : null },
      });
    }
    await prisma.cart.update({ where: { id: cart.id }, data: { lastActivityAt: new Date(), status: 'ACTIVE' } });
    const sessionKey = await getTrackKey();
    await track(tenant.id, 'add_to_cart', { sessionKey, productId });
    return ok(await cartView(cartKey, 'SAR'), 201);
  } catch (e) { return handleApiError(e); }
}

const patchSchema = z.object({
  slug: z.string().min(1),
  itemId: z.string().min(1),
  qty: z.number().int().min(0).max(999).optional(),
  trainingOptionId: z.string().optional().nullable(),
  note: z.string().max(500).optional(),
});

async function PATCH_impl(req: NextRequest) {
  try {
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { slug, itemId } = parsed.data;
    const tenant = await storeTenantBySlug(slug);
    if (!tenant) return fail(404, 'STORE_NOT_AVAILABLE');
    const cartKey = await getCartKey(slug);
    const item = await prisma.cartItem.findFirst({ where: { id: itemId, cartKey } });
    if (!item) return fail(404, 'NOT_FOUND');
    if (parsed.data.qty !== undefined) {
      if (parsed.data.qty === 0) {
        await prisma.cartItem.delete({ where: { id: itemId } });
        const sessionKey = await getTrackKey();
        await track(tenant.id, 'remove_from_cart', { sessionKey, productId: item.productId });
      } else {
        const product = await prisma.product.findUnique({ where: { id: item.productId } });
        if (product && product.productType === 'HARDWARE' && parsed.data.qty > product.stock) return fail(422, 'STOCK_INSUFFICIENT', { available: product.stock });
        await prisma.cartItem.update({ where: { id: itemId }, data: { qty: parsed.data.qty } });
      }
    }
    if (parsed.data.trainingOptionId !== undefined) {
      if (parsed.data.trainingOptionId) {
        const t = await prisma.trainingOption.findFirst({ where: { id: parsed.data.trainingOptionId, tenantId: tenant.id, active: true } });
        if (!t) return fail(422, 'TRAINING_OPTION_INVALID');
        const sessionKey = await getTrackKey();
        await track(tenant.id, 'training_selected', { sessionKey, productId: item.productId, meta: { trainingOptionId: t.id } });
      }
      await prisma.cartItem.update({ where: { id: itemId }, data: { trainingOptionId: parsed.data.trainingOptionId || null } });
    }
    if (parsed.data.note !== undefined) {
      const cart = await ensureCart(cartKey, tenant.id);
      await prisma.cart.update({ where: { id: cart.id }, data: { note: parsed.data.note.slice(0, 500) || null } });
    }
    await prisma.cart.updateMany({ where: { cartKey }, data: { lastActivityAt: new Date() } });
    return ok(await cartView(cartKey, 'SAR'));
  } catch (e) { return handleApiError(e); }
}

async function DELETE_impl(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const slug = url.searchParams.get('slug') ?? '';
    const itemId = url.searchParams.get('itemId') ?? '';
    const tenant = await storeTenantBySlug(slug);
    if (!tenant) return fail(404, 'STORE_NOT_AVAILABLE');
    const cartKey = await getCartKey(slug);
    const item = await prisma.cartItem.findFirst({ where: { id: itemId, cartKey } });
    if (!item) return fail(404, 'NOT_FOUND');
    await prisma.cartItem.delete({ where: { id: itemId } });
    const sessionKey = await getTrackKey();
    await track(tenant.id, 'remove_from_cart', { sessionKey, productId: item.productId });
    return ok(await cartView(cartKey, 'SAR'));
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

export function DELETE(...args: Parameters<typeof DELETE_impl>) {
  return withRequestScope(() => DELETE_impl(...args));
}
