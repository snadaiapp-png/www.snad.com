import { NextRequest } from 'next/server';
import { withRequestScope } from '@/lib/db';
import { z } from 'zod';
import { crudList, crudCreate, crudUpdate, crudDelete, isoDate } from '@/lib/commerce/crud-factory';

// Coupons (Admin → Store → Coupons) — server-side validation only at checkout.
const schema = z.object({
  code: z.string().min(2).max(30).regex(/^[A-Za-z0-9_-]+$/),
  type: z.enum(['PERCENT', 'FIXED']),
  value: z.number().min(0).max(1000000),
  minOrderValue: z.number().nonnegative().optional().nullable(),
  startsAt: isoDate, endsAt: isoDate,
  usageLimit: z.number().int().min(1).max(1000000).optional().nullable(),
  status: z.enum(['ACTIVE', 'PAUSED', 'ARCHIVED']).optional(),
});

const GET_impl = crudList({
  model: 'coupon', entity: 'Coupon',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'offer.update',
  orderBy: { createdAt: 'desc' },
});

const POST_impl = crudCreate({
  model: 'coupon', entity: 'Coupon',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'offer.create',
  createSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeCreate: (d, user) => {
    if (d.type === 'PERCENT' && (d.value as number) > 100) throw new Error('PERCENT_MAX_100');
    if (d.startsAt) (d as Record<string, unknown>).startsAt = new Date(d.startsAt as string);
    if (d.endsAt) (d as Record<string, unknown>).endsAt = new Date(d.endsAt as string);
    return { ...d, tenantId: d.tenantId, code: (d.code as string).toUpperCase() };
  },
});

const PATCH_impl = crudUpdate({
  model: 'coupon', entity: 'Coupon',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'offer.update',
  updateSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeUpdate: (d) => {
    if (d.type === 'PERCENT' && (d.value as number) > 100) throw new Error('PERCENT_MAX_100');
    if (d.startsAt) (d as Record<string, unknown>).startsAt = new Date(d.startsAt as string);
    if (d.endsAt) (d as Record<string, unknown>).endsAt = new Date(d.endsAt as string);
    if (d.code) (d as Record<string, unknown>).code = (d.code as string).toUpperCase();
    return d;
  },
  auditFields: (d) => ({ code: d.code, type: d.type, value: d.value, status: d.status }),
});

const DELETE_impl = crudDelete({
  model: 'coupon', entity: 'Coupon',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'offer.update',
});

export const GET = (...args: Parameters<typeof GET_impl>) => withRequestScope(() => GET_impl(...args));
export const POST = (...args: Parameters<typeof POST_impl>) => withRequestScope(() => POST_impl(...args));
export const PATCH = (...args: Parameters<typeof PATCH_impl>) => withRequestScope(() => PATCH_impl(...args));
export const DELETE = (...args: Parameters<typeof DELETE_impl>) => withRequestScope(() => DELETE_impl(...args));
