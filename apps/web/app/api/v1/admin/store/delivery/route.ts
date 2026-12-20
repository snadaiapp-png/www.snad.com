import { NextRequest } from 'next/server';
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

export const GET = crudList({
  model: 'deliveryOption', entity: 'DeliveryOption',
  readPerm: 'store.read', writePerm: 'shipping.update',
  tenantField: 'tenantId',
  orderBy: { position: 'asc' },
});

export const POST = crudCreate({
  model: 'deliveryOption', entity: 'DeliveryOption',
  readPerm: 'store.read', writePerm: 'shipping.update',
  createSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeCreate: (d, user) => {
    if ((d.etaMaxDays as number) < (d.etaMinDays as number)) throw new Error('ETA_WINDOW_INVALID');
    return { ...d, tenantId: d.tenantId, countries: d.countries ?? '["*"]' };
  },
});

export const PATCH = crudUpdate({
  model: 'deliveryOption', entity: 'DeliveryOption',
  readPerm: 'store.read', writePerm: 'shipping.update',
  updateSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  auditFields: (d) => ({ name: d.nameAr, type: d.type, cost: d.cost, eta: [d.etaMinDays, d.etaMaxDays], active: d.active }),
});

export const DELETE = crudDelete({
  model: 'deliveryOption', entity: 'DeliveryOption',
  readPerm: 'store.read', writePerm: 'shipping.update',
});
