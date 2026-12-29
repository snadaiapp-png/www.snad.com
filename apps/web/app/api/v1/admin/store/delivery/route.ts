import { NextRequest } from 'next/server';
import { withRequestScope } from '@/lib/db';
import { z } from 'zod';
import { crudList, crudCreate, crudUpdate, crudDelete } from '@/lib/commerce/crud-factory';

// Delivery options (Admin → Store → Delivery) — estimates only, never guaranteed.
const schema = z.object({
  nameAr: z.string().min(2).max(80),
  nameEn: z.string().min(2).max(80),
  type: z.enum(['STANDARD', 'EXPRESS', 'DIGITAL', 'INSTALLATION', 'PICKUP']),
  cost: z.number().nonnegative(),
  etaMinDays: z.number().int().min(0).max(90),
  etaMaxDays: z.number().int().min(0).max(90),
  conditionsAr: z.string().max(300).optional().nullable(),
  conditionsEn: z.string().max(300).optional().nullable(),
  countries: z.string().max(300).optional(), // JSON ["*"] or ["SA",...]
  active: z.boolean().optional(),
  position: z.number().int().optional(),
});

const GET_impl = crudList({
  model: 'deliveryOption', entity: 'DeliveryOption',
  readPerm: 'store.read', writePerm: 'shipping.update',
  tenantField: 'tenantId',
  orderBy: { position: 'asc' },
});

const POST_impl = crudCreate({
  model: 'deliveryOption', entity: 'DeliveryOption',
  readPerm: 'store.read', writePerm: 'shipping.update',
  createSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeCreate: (d, user) => {
    if ((d.etaMaxDays as number) < (d.etaMinDays as number)) throw new Error('ETA_WINDOW_INVALID');
    return { ...d, tenantId: d.tenantId, countries: d.countries ?? '["*"]' };
  },
});

const PATCH_impl = crudUpdate({
  model: 'deliveryOption', entity: 'DeliveryOption',
  readPerm: 'store.read', writePerm: 'shipping.update',
  updateSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  auditFields: (d) => ({ name: d.nameAr, type: d.type, cost: d.cost, eta: [d.etaMinDays, d.etaMaxDays], active: d.active }),
});

const DELETE_impl = crudDelete({
  model: 'deliveryOption', entity: 'DeliveryOption',
  readPerm: 'store.read', writePerm: 'shipping.update',
});

export const GET = (...args: Parameters<typeof GET_impl>) => withRequestScope(() => GET_impl(...args));
export const POST = (...args: Parameters<typeof POST_impl>) => withRequestScope(() => POST_impl(...args));
export const PATCH = (...args: Parameters<typeof PATCH_impl>) => withRequestScope(() => PATCH_impl(...args));
export const DELETE = (...args: Parameters<typeof DELETE_impl>) => withRequestScope(() => DELETE_impl(...args));
