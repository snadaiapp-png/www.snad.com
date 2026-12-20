import { NextRequest } from 'next/server';
import { z } from 'zod';
import { crudList, crudCreate, crudUpdate, crudDelete, isoDate } from '@/lib/commerce/crud-factory';

// Offers (Admin → Store → Offers) — real windows only; publish/pause actions.
const schema = z.object({
  nameAr: z.string().min(2).max(120),
  nameEn: z.string().min(2).max(120),
  descAr: z.string().max(500).optional().nullable(),
  descEn: z.string().max(500).optional().nullable(),
  type: z.enum(['PERCENT', 'FIXED', 'BUNDLE']),
  value: z.number().min(0).max(1000000),
  offerPrice: z.number().nonnegative().optional().nullable(),
  scopeType: z.enum(['ALL', 'PRODUCT', 'CATEGORY', 'COLLECTION']),
  productId: z.string().optional().nullable(),
  categoryId: z.string().optional().nullable(),
  collectionId: z.string().optional().nullable(),
  startsAt: isoDate, endsAt: isoDate,
  termsAr: z.string().max(1000).optional().nullable(),
  termsEn: z.string().max(1000).optional().nullable(),
  usageLimit: z.number().int().min(1).max(100000).optional().nullable(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'PAUSED', 'ARCHIVED']).optional(),
});

export const GET = crudList({
  model: 'offer', entity: 'Offer',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'offer.update',
  orderBy: { createdAt: 'desc' },
});

export const POST = crudCreate({
  model: 'offer', entity: 'Offer',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'offer.create',
  createSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeCreate: (d, user) => {
    if (d.type === 'PERCENT' && (d.value as number) > 100) throw new Error('PERCENT_MAX_100');
    if (d.startsAt) (d as Record<string, unknown>).startsAt = new Date(d.startsAt as string);
    if (d.endsAt) (d as Record<string, unknown>).endsAt = new Date(d.endsAt as string);
    if (d.startsAt && d.endsAt && new Date(d.startsAt as string) >= new Date(d.endsAt as string)) throw new Error('WINDOW_INVALID');
    return { ...d, tenantId: d.tenantId };
  },
});

export const PATCH = crudUpdate({
  model: 'offer', entity: 'Offer',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'offer.update',
  updateSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeUpdate: async (d) => {
    if (d.type === 'PERCENT' && (d.value as number) > 100) throw new Error('PERCENT_MAX_100');
    if (d.startsAt) (d as Record<string, unknown>).startsAt = new Date(d.startsAt as string);
    if (d.endsAt) (d as Record<string, unknown>).endsAt = new Date(d.endsAt as string);
    return d;
  },
  auditFields: (d) => ({ name: d.nameAr, type: d.type, value: d.value, status: d.status, startsAt: d.startsAt, endsAt: d.endsAt }),
});

export const DELETE = crudDelete({
  model: 'offer', entity: 'Offer',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'offer.update',
});
