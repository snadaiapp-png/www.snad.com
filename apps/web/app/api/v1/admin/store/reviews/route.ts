import { NextRequest } from 'next/server';
import { z } from 'zod';
import { crudList, crudUpdate } from '@/lib/commerce/crud-factory';

// Reviews moderation (Admin → Store → Reviews) — verified-only public display.
const patchSchema = z.object({
  status: z.enum(['PENDING', 'PUBLISHED', 'REJECTED']),
  verified: z.boolean().optional(),
});

export const GET = crudList({
  model: 'review', entity: 'Review',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  orderBy: { createdAt: 'desc' },
  include: { product: { select: { id: true, nameAr: true, nameEn: true, sku: true, slug: true } } },
});

export const PATCH = crudUpdate({
  model: 'review', entity: 'Review',
  tenantField: 'tenantId',
  readPerm: 'store.read', writePerm: 'product.update',
  updateSchema: patchSchema as unknown as z.ZodType<Record<string, unknown>>,
  auditFields: (d) => ({ status: d.status, verified: d.verified }),
});
