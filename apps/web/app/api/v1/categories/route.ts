import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';

export async function GET() {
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

export async function POST(req: NextRequest) {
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

export async function PATCH(req: NextRequest) {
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

export async function DELETE(req: NextRequest) {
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
