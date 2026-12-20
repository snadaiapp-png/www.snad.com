import { NextRequest } from 'next/server';
import { z } from 'zod';
import { crudList, crudCreate, crudUpdate, crudDelete } from '@/lib/commerce/crud-factory';

// Training options (Admin → Store → Training) — global + per-product.
const schema = z.object({
  productId: z.string().optional().nullable(),
  nameAr: z.string().min(2).max(120),
  nameEn: z.string().min(2).max(120),
  descAr: z.string().max(500).optional().nullable(),
  descEn: z.string().max(500).optional().nullable(),
  durationHours: z.number().min(0).max(200).optional().nullable(),
  price: z.number().nonnegative(),
  deliveryMethod: z.enum(['NONE', 'DOCUMENTATION', 'VIDEO', 'ONLINE', 'ONSITE', 'CUSTOM']),
  availability: z.string().max(120).optional().nullable(),
  schedulingNote: z.string().max(200).optional().nullable(),
  active: z.boolean().optional(),
  position: z.number().int().optional(),
});

export const GET = crudList({
  model: 'trainingOption', entity: 'TrainingOption',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  orderBy: { position: 'asc' },
  include: { product: { select: { id: true, nameAr: true, nameEn: true, sku: true } } },
});

export const POST = crudCreate({
  model: 'trainingOption', entity: 'TrainingOption',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  createSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeCreate: (d) => ({ ...d, tenantId: d.tenantId, productId: d.productId || null }),
});

export const PATCH = crudUpdate({
  model: 'trainingOption', entity: 'TrainingOption',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  updateSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  auditFields: (d) => ({ name: d.nameAr, price: d.price, method: d.deliveryMethod, active: d.active }),
});

export const DELETE = crudDelete({
  model: 'trainingOption', entity: 'TrainingOption',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
});
