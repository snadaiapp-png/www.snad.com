import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { getCartKey, setCartKey } from '@/lib/store/cart';

async function tenantBySlug(slug: string) {
  return prisma.tenant.findUnique({ where: { slug } });
}

async function cartItems(cartKey: string) {
  const rows = await prisma.cartItem.findMany({
    where: { cartKey },
    orderBy: { createdAt: 'asc' },
    select: { id: true, qty: true, productId: true, product: { select: { id: true, sku: true, nameAr: true, nameEn: true, price: true, stock: true, status: true } } },
  });
  return rows.filter((r) => r.product.status === 'ACTIVE');
}

export async function GET(req: NextRequest) {
  try {
    const slug = new URL(req.url).searchParams.get('slug') ?? '';
    const tenant = await tenantBySlug(slug);
    if (!tenant || tenant.status !== 'ACTIVE') return fail(404, 'STORE_NOT_AVAILABLE');
    const cartKey = await getCartKey(slug);
    const items = await cartItems(cartKey);
    const subtotal = items.reduce((s, i) => s + i.product.price * i.qty, 0);
    const tax = Math.round(subtotal * tenant.taxRate * 100) / 100;
    return ok({ items, subtotal, tax, total: subtotal + tax, currency: tenant.currency });
  } catch (e) {
    return handleApiError(e);
  }
}

const addSchema = z.object({
  slug: z.string().min(1),
  productId: z.string().min(1),
  qty: z.number().int().min(1).max(100).default(1),
});

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseBody(req, addSchema);
    if ('response' in parsed) return parsed.response;
    const { slug, productId } = parsed.data;
    const qty = parsed.data.qty ?? 1;
    const tenant = await tenantBySlug(slug);
    if (!tenant || tenant.status !== 'ACTIVE' || !tenant.storefrontEnabled) return fail(404, 'STORE_NOT_AVAILABLE');

    const product = await prisma.product.findFirst({ where: { id: productId, tenantId: tenant.id, status: 'ACTIVE' } });
    if (!product) return fail(404, 'PRODUCT_NOT_FOUND');
    if (product.stock < qty) return fail(422, 'STOCK_INSUFFICIENT', { available: product.stock });

    const cartKey = await getCartKey(slug);
    const existing = await prisma.cartItem.findFirst({ where: { cartKey, productId } });
    const newQty = Math.min(product.stock, (existing?.qty ?? 0) + qty);
    if (existing) {
      await prisma.cartItem.update({ where: { id: existing.id }, data: { qty: newQty } });
    } else {
      await prisma.cartItem.create({ data: { cartKey, tenantId: tenant.id, productId, qty: newQty } });
      await setCartKey(slug, cartKey);
    }
    return ok({ added: true, qty: newQty }, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

const updateSchema = z.object({
  slug: z.string().min(1),
  itemId: z.string().min(1),
  qty: z.number().int().min(0).max(100),
});

export async function PATCH(req: NextRequest) {
  try {
    const parsed = await parseBody(req, updateSchema);
    if ('response' in parsed) return parsed.response;
    const { slug, itemId } = parsed.data;
    const qty = parsed.data.qty ?? 0;
    const cartKey = await getCartKey(slug);
    const item = await prisma.cartItem.findFirst({ where: { id: itemId, cartKey } });
    if (!item) return fail(404, 'NOT_FOUND');
    if (qty === 0) {
      await prisma.cartItem.delete({ where: { id: itemId } });
      return ok({ removed: true });
    }
    const product = await prisma.product.findUnique({ where: { id: item.productId } });
    if (product && qty > product.stock) return fail(422, 'STOCK_INSUFFICIENT', { available: product.stock });
    const updated = await prisma.cartItem.update({ where: { id: itemId }, data: { qty } });
    return ok(updated);
  } catch (e) {
    return handleApiError(e);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const slug = new URL(req.url).searchParams.get('slug') ?? '';
    const itemId = new URL(req.url).searchParams.get('itemId') ?? '';
    const cartKey = await getCartKey(slug);
    const item = await prisma.cartItem.findFirst({ where: { id: itemId, cartKey } });
    if (!item) return fail(404, 'NOT_FOUND');
    await prisma.cartItem.delete({ where: { id: itemId } });
    return ok({ removed: true });
  } catch (e) {
    return handleApiError(e);
  }
}
