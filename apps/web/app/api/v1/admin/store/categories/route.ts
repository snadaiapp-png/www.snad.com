import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { crudList, crudCreate, crudUpdate, crudDelete } from '@/lib/commerce/crud-factory';

// Categories (Admin → Store) — store-level catalog taxonomy.
const schema = z.object({
  nameAr: z.string().min(2).max(80),
  nameEn: z.string().min(2).max(80),
  position: z.number().int().min(0).max(999).optional().default(0),
});

export const GET = crudList({
  model: 'category', entity: 'Category',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  orderBy: { position: 'asc' },
  include: { _count: { select: { products: true } } },
});

export const POST = crudCreate({
  model: 'category', entity: 'Category',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  createSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeCreate: (d) => ({ ...d, tenantId: d.tenantId }),
});

export const PATCH = crudUpdate({
  model: 'category', entity: 'Category',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  updateSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  auditFields: (d) => ({ nameAr: d.nameAr, position: d.position }),
});

export const DELETE = crudDelete({
  model: 'category', entity: 'Category',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  deletable: async (id) => {
    const n = await prisma.product.count({ where: { categoryId: id } });
    return n === 0 ? { ok: true } : { ok: false, reason: 'CATEGORY_HAS_PRODUCTS' };
  },
});
