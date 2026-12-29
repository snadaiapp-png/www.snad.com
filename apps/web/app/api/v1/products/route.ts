import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError, paginationParams } from '@/lib/api/http';

async function GET_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('products.view');
    const tenantId = user.tenantId!;
    const url = new URL(req.url);
    const q = url.searchParams.get('q')?.trim() ?? '';
    const category = url.searchParams.get('category') ?? '';
    const status = url.searchParams.get('status') ?? '';
    const lowStock = url.searchParams.get('lowStock') === '1';
    const { skip, take, page, pageSize } = paginationParams(url);

    const where = {
      tenantId,
      ...(q ? { OR: [{ nameAr: { contains: q, mode: 'insensitive' as const } }, { nameEn: { contains: q, mode: 'insensitive' as const } }, { sku: { contains: q, mode: 'insensitive' as const } }] } : {}),
      ...(category ? { categoryId: category } : {}),
      ...(status ? { status } : {}),
      ...(lowStock ? { stock: { lte: 15 } } : {}),
    };
    const [rows, count] = await Promise.all([
      prisma.product.findMany({
        where, orderBy: { createdAt: 'desc' }, skip, take,
        select: {
          id: true, sku: true, nameAr: true, nameEn: true, price: true, cost: true, stock: true, status: true, createdAt: true,
          category: { select: { id: true, nameAr: true, nameEn: true } },
        },
      }),
      prisma.product.count({ where }),
    ]);
    return ok({ items: rows, page, pageSize, total: count });
  } catch (e) {
    return handleApiError(e);
  }
}

const createSchema = z.object({
  sku: z.string().min(2).max(40),
  nameAr: z.string().min(2).max(150),
  nameEn: z.string().min(2).max(150),
  descriptionAr: z.string().max(2000).optional().or(z.literal('')),
  descriptionEn: z.string().max(2000).optional().or(z.literal('')),
  categoryId: z.string().optional().or(z.literal('')),
  price: z.number().nonnegative(),
  cost: z.number().nonnegative().optional().default(0),
  stock: z.number().int().nonnegative().default(0),
  status: z.enum(['ACTIVE', 'DRAFT', 'ARCHIVED']).optional().default('ACTIVE'),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('products.manage');
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const dupe = await prisma.product.findUnique({ where: { tenantId_sku: { tenantId: user.tenantId!, sku: d.sku } } });
    if (dupe) return fail(409, 'SKU_TAKEN');
    const product = await prisma.product.create({
      data: {
        tenantId: user.tenantId!, sku: d.sku, slug: `${d.sku.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`,
        nameAr: d.nameAr, nameEn: d.nameEn,
        descriptionAr: d.descriptionAr || null, descriptionEn: d.descriptionEn || null,
        categoryId: d.categoryId || null, price: d.price, cost: d.cost, stock: d.stock, status: d.status,
      },
    });
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'CREATE', entity: 'Product', entityId: product.id, meta: { sku: d.sku, price: d.price }, ip: clientIp(req) });
    return ok(product, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

const patchSchema = z.object({
  id: z.string().min(1),
  sku: z.string().min(2).max(40).optional(),
  nameAr: z.string().min(2).max(150).optional(),
  nameEn: z.string().min(2).max(150).optional(),
  descriptionAr: z.string().max(2000).optional().or(z.literal('')),
  descriptionEn: z.string().max(2000).optional().or(z.literal('')),
  categoryId: z.string().optional().or(z.literal('')),
  price: z.number().nonnegative().optional(),
  cost: z.number().nonnegative().optional(),
  stock: z.number().int().nonnegative().optional(),
  status: z.enum(['ACTIVE', 'DRAFT', 'ARCHIVED']).optional(),
});

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('products.manage');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { id, ...fields } = parsed.data;
    const existing = await prisma.product.findFirst({ where: { id, tenantId: user.tenantId! } });
    if (!existing) return fail(404, 'NOT_FOUND');
    if (fields.sku && fields.sku !== existing.sku) {
      const dupe = await prisma.product.findUnique({ where: { tenantId_sku: { tenantId: user.tenantId!, sku: fields.sku } } });
      if (dupe) return fail(409, 'SKU_TAKEN');
    }
    const updated = await prisma.product.update({
      where: { id },
      data: {
        ...(fields.sku ? { sku: fields.sku } : {}),
        ...(fields.nameAr ? { nameAr: fields.nameAr } : {}),
        ...(fields.nameEn ? { nameEn: fields.nameEn } : {}),
        ...(fields.descriptionAr !== undefined ? { descriptionAr: fields.descriptionAr || null } : {}),
        ...(fields.descriptionEn !== undefined ? { descriptionEn: fields.descriptionEn || null } : {}),
        ...(fields.categoryId !== undefined ? { categoryId: fields.categoryId || null } : {}),
        ...(fields.price !== undefined ? { price: fields.price } : {}),
        ...(fields.cost !== undefined ? { cost: fields.cost } : {}),
        ...(fields.stock !== undefined ? { stock: fields.stock } : {}),
        ...(fields.status ? { status: fields.status } : {}),
      },
    });
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'UPDATE', entity: 'Product', entityId: id, meta: { fields: Object.keys(fields) }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) {
    return handleApiError(e);
  }
}

async function DELETE_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('products.manage');
    const id = new URL(req.url).searchParams.get('id') ?? '';
    const existing = await prisma.product.findFirst({
      where: { id, tenantId: user.tenantId! },
      include: { _count: { select: { orderItems: true, quotationItems: true } } },
    });
    if (!existing) return fail(404, 'NOT_FOUND');
    if (existing._count.orderItems + existing._count.quotationItems > 0) {
      // Soft-archive to preserve history integrity
      const archived = await prisma.product.update({ where: { id }, data: { status: 'ARCHIVED' } });
      await audit({ tenantId: user.tenantId, userId: user.id, action: 'UPDATE', entity: 'Product', entityId: id, meta: { archived: true, reason: 'HAS_ORDER_HISTORY' }, ip: clientIp(req) });
      return ok({ archived: true, product: archived });
    }
    await prisma.product.delete({ where: { id } });
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'DELETE', entity: 'Product', entityId: id, meta: { sku: existing.sku }, ip: clientIp(req) });
    return ok({ deleted: true });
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

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

export function DELETE(...args: Parameters<typeof DELETE_impl>) {
  return withRequestScope(() => DELETE_impl(...args));
}
