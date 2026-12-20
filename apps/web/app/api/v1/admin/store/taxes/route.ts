import { NextRequest } from 'next/server';
import { z } from 'zod';
import { crudList, crudCreate, crudUpdate, crudDelete } from '@/lib/commerce/crud-factory';

// Taxes (Admin → Store → Taxes) — country-aware VAT configuration.
const schema = z.object({
  nameAr: z.string().min(2).max(120),
  nameEn: z.string().min(2).max(120),
  country: z.string().min(1).max(2),
  rate: z.number().min(0).max(1),
  inclusive: z.boolean().optional().default(false),
  active: z.boolean().optional().default(true),
});

export const GET = crudList({
  model: 'taxRate', entity: 'TaxRate',
  readPerm: 'store.read', writePerm: 'product.update',
  orderBy: { country: 'asc' },
});

export const POST = crudCreate({
  model: 'taxRate', entity: 'TaxRate',
  readPerm: 'store.read', writePerm: 'product.update',
  createSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeCreate: (d) => ({ ...d, country: (d.country as string).toUpperCase() }),
});

export const PATCH = crudUpdate({
  model: 'taxRate', entity: 'TaxRate',
  readPerm: 'store.read', writePerm: 'product.update',
  updateSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeUpdate: (d) => (d.country ? { ...d, country: (d.country as string).toUpperCase() } : d),
  auditFields: (d) => ({ country: d.country, rate: d.rate }),
});

export const DELETE = crudDelete({
  model: 'taxRate', entity: 'TaxRate',
  readPerm: 'store.read', writePerm: 'product.update',
});
