import { NextRequest } from 'next/server';
import { withRequestScope } from '@/lib/db';
import { z } from 'zod';
import { crudList, crudCreate, crudUpdate, crudDelete } from '@/lib/commerce/crud-factory';

// Collections (Admin → Store) — curated product groups with publish flow.
const schema = z.object({
  nameAr: z.string().min(2).max(80),
  nameEn: z.string().min(2).max(80),
  slug: z.string().min(2).max(80).regex(/^[a-z0-9-]+$/),
  descAr: z.string().max(300).optional().nullable(),
  descEn: z.string().max(300).optional().nullable(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
  position: z.number().int().min(0).max(999).optional().default(0),
  productIds: z.array(z.string()).max(50).optional(),
});

const GET_impl = crudList({
  model: 'collection', entity: 'Collection',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  orderBy: { position: 'asc' },
  include: { items: { include: { product: { select: { id: true, nameAr: true, nameEn: true, sku: true, slug: true } } }, orderBy: { position: 'asc' } }, _count: { select: { items: true } } },
});

const POST_impl = crudCreate({
  model: 'collection', entity: 'Collection',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  createSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeCreate: async (d, user) => {
    const { productIds, ...rest } = d as Record<string, unknown> & { productIds?: string[] };
    return {
      ...rest,
      tenantId: (d as { tenantId?: string }).tenantId,
      ...(productIds ? { items: { create: (productIds as string[]).map((productId: string, position: number) => ({ productId, position })) } } : {}),
    };
  },
});

const PATCH_impl = crudUpdate({
  model: 'collection', entity: 'Collection',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  updateSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeUpdate: async (d) => {
    const { productIds, ...rest } = d as Record<string, unknown> & { productIds?: string[] };
    if (!productIds) return rest;
    return rest; // item list updated via /collections/items (PUT)
  },
});

const DELETE_impl = crudDelete({
  model: 'collection', entity: 'Collection',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
});

export const GET = (...args: Parameters<typeof GET_impl>) => withRequestScope(() => GET_impl(...args));
export const POST = (...args: Parameters<typeof POST_impl>) => withRequestScope(() => POST_impl(...args));
export const PATCH = (...args: Parameters<typeof PATCH_impl>) => withRequestScope(() => PATCH_impl(...args));
export const DELETE = (...args: Parameters<typeof DELETE_impl>) => withRequestScope(() => DELETE_impl(...args));
