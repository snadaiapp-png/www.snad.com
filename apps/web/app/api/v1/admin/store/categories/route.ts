import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { crudList, crudCreate, crudUpdate, crudDelete } from '@/lib/commerce/crud-factory';

// Categories (Admin → Store) — store-level catalog taxonomy.
const schema = z.object({
  nameAr: z.string().min(2).max(80),
  nameEn: z.string().min(2).max(80),
  position: z.number().int().min(0).max(999).optional().default(0),
});

const GET_impl = crudList({
  model: 'category', entity: 'Category',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  orderBy: { position: 'asc' },
  include: { _count: { select: { products: true } } },
});

const POST_impl = crudCreate({
  model: 'category', entity: 'Category',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  createSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeCreate: (d) => ({ ...d, tenantId: d.tenantId }),
});

const PATCH_impl = crudUpdate({
  model: 'category', entity: 'Category',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  updateSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  auditFields: (d) => ({ nameAr: d.nameAr, position: d.position }),
});

const DELETE_impl = crudDelete({
  model: 'category', entity: 'Category',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  deletable: async (id) => {
    const n = await prisma.product.count({ where: { categoryId: id } });
    return n === 0 ? { ok: true } : { ok: false, reason: 'CATEGORY_HAS_PRODUCTS' };
  },
});

export const GET = (...args: Parameters<typeof GET_impl>) => withRequestScope(() => GET_impl(...args));
export const POST = (...args: Parameters<typeof POST_impl>) => withRequestScope(() => POST_impl(...args));
export const PATCH = (...args: Parameters<typeof PATCH_impl>) => withRequestScope(() => PATCH_impl(...args));
export const DELETE = (...args: Parameters<typeof DELETE_impl>) => withRequestScope(() => DELETE_impl(...args));
