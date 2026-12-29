import { NextRequest } from 'next/server';
import { z } from 'zod';
import { crudList, crudCreate, crudUpdate, crudDelete } from '@/lib/commerce/crud-factory';
import { withRequestScope } from '@/lib/db';

// Taxes (Admin → Store → Taxes) — country-aware VAT configuration.
const schema = z.object({
  nameAr: z.string().min(2).max(120),
  nameEn: z.string().min(2).max(120),
  country: z.string().min(1).max(2),
  rate: z.number().min(0).max(1),
  inclusive: z.boolean().optional().default(false),
  active: z.boolean().optional().default(true),
});

const GET_impl = crudList({
  model: 'taxRate', entity: 'TaxRate',
  readPerm: 'store.read', writePerm: 'product.update',
  orderBy: { country: 'asc' },
});

const POST_impl = crudCreate({
  model: 'taxRate', entity: 'TaxRate',
  readPerm: 'store.read', writePerm: 'product.update',
  createSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeCreate: (d) => ({ ...d, country: (d.country as string).toUpperCase() }),
});

const PATCH_impl = crudUpdate({
  model: 'taxRate', entity: 'TaxRate',
  readPerm: 'store.read', writePerm: 'product.update',
  updateSchema: schema as unknown as z.ZodType<Record<string, unknown>>,
  beforeUpdate: (d) => (d.country ? { ...d, country: (d.country as string).toUpperCase() } : d),
  auditFields: (d) => ({ country: d.country, rate: d.rate }),
});

const DELETE_impl = crudDelete({
  model: 'taxRate', entity: 'TaxRate',
  readPerm: 'store.read', writePerm: 'product.update',
});

// ORDER 16D — every route opens its AsyncLocalStorage scope context BEFORE the
// first await, so the server-derived scope (bindScope from the verified
// session) reaches every continuation of the handler. Without it the fallback
// enterWith binding is not visible to the caller's continuation and the DB
// layer fail-closes (measured: taxes POST → 42501 RLS violation).
export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

export function DELETE(...args: Parameters<typeof DELETE_impl>) {
  return withRequestScope(() => DELETE_impl(...args));
}
