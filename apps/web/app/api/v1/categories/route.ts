import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';

async function GET_impl() {
  try {
    const user = await requireTenantUser('categories.view');
    const rows = await prisma.category.findMany({
      where: { tenantId: user.tenantId! },
      orderBy: { createdAt: 'asc' },
      select: { id: true, nameAr: true, nameEn: true, createdAt: true, _count: { select: { products: true } } },
    });
    return ok({ items: rows.map((c) => ({ ...c, productsCount: c._count.products })) });
  } catch (e) {
    return handleApiError(e);
  }
}

const createSchema = z.object({
  nameAr: z.string().min(2).max(100),
  nameEn: z.string().min(2).max(100),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('categories.manage');
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const cat = await prisma.category.create({ data: { tenantId: user.tenantId!, ...parsed.data } });
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'CREATE', entity: 'Category', entityId: cat.id, meta: { nameAr: cat.nameAr }, ip: clientIp(req) });
    return ok(cat, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

const patchSchema = z.object({ id: z.string().min(1), nameAr: z.string().min(2).max(100).optional(), nameEn: z.string().min(2).max(100).optional() });

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('categories.manage');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { id, ...fields } = parsed.data;
    const existing = await prisma.category.findFirst({ where: { id, tenantId: user.tenantId! } });
    if (!existing) return fail(404, 'NOT_FOUND');
    const updated = await prisma.category.update({ where: { id }, data: fields });
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'UPDATE', entity: 'Category', entityId: id, meta: fields, ip: clientIp(req) });
    return ok(updated);
  } catch (e) {
    return handleApiError(e);
  }
}

async function DELETE_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('categories.manage');
    const id = new URL(req.url).searchParams.get('id') ?? '';
    const existing = await prisma.category.findFirst({
      where: { id, tenantId: user.tenantId! }, include: { _count: { select: { products: true } } },
    });
    if (!existing) return fail(404, 'NOT_FOUND');
    if (existing._count.products > 0) return fail(409, 'HAS_PRODUCTS');
    await prisma.category.delete({ where: { id } });
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'DELETE', entity: 'Category', entityId: id, meta: { nameAr: existing.nameAr }, ip: clientIp(req) });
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
