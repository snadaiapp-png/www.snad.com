import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { listCurrencies, rateProvenance } from '@/lib/commerce/currency-engine';

// Currencies (Admin → Store → Currencies) — MANUAL override with audit.
// A rate-provider connection would flip source=PROVIDER; until then honest MANUAL.
async function GET_impl() {
  try {
    await requirePermission('store.read');
    const rows = await listCurrencies();
    return ok({ base: 'SAR', currencies: rows, providerConnected: rows.some((r) => r.source === 'PROVIDER') });
  } catch (e) { return handleApiError(e); }
}

const createSchema = z.object({
  code: z.string().length(3).toUpperCase(),
  nameAr: z.string().min(2).max(60),
  nameEn: z.string().min(2).max(60),
  symbol: z.string().min(1).max(8),
  rateToBase: z.number().positive(),
  position: z.number().int().min(0).max(99).optional().default(0),
  active: z.boolean().optional().default(true),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('currency.update');
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const exists = await prisma.currency.findUnique({ where: { code: d.code } });
    if (exists) return fail(409, 'CURRENCY_EXISTS');
    if (d.rateToBase === 1 && !exists) {
      // Only SAR may be the base — refuse silent base changes
      const base = await prisma.currency.findFirst({ where: { isBase: true } });
      if (!base || base.code !== d.code) return fail(422, 'BASE_LOCKED_TO_SAR');
    }
    const cur = await prisma.currency.create({ data: { ...d, isBase: false, source: 'MANUAL' } });
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'CREATE', entity: 'Currency', entityId: d.code, meta: { rateToBase: d.rateToBase }, ip: clientIp(req) });
    return ok(cur, 201);
  } catch (e) { return handleApiError(e); }
}

const patchSchema = z.object({
  code: z.string().length(3),
  rateToBase: z.number().positive().optional(),
  nameAr: z.string().min(2).max(60).optional(),
  nameEn: z.string().min(2).max(60).optional(),
  symbol: z.string().min(1).max(8).optional(),
  position: z.number().int().optional(),
  active: z.boolean().optional(),
});

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requirePermission('currency.update');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { code, ...fields } = parsed.data;
    const existing = await prisma.currency.findUnique({ where: { code: code.toUpperCase() } });
    if (!existing) return fail(404, 'NOT_FOUND');
    if (existing.isBase && fields.rateToBase != null && fields.rateToBase !== 1) return fail(422, 'BASE_RATE_LOCKED');
    if (fields.rateToBase != null) (fields as Record<string, unknown>).source = 'MANUAL'; // explicit manual override
    const updated = await prisma.currency.update({ where: { code: existing.code }, data: fields });
    await audit({
      userId: user.id, tenantId: user.tenantId, action: 'UPDATE', entity: 'Currency', entityId: existing.code,
      meta: { oldValue: { rateToBase: existing.rateToBase, active: existing.active }, newValue: { rateToBase: (fields.rateToBase as number) ?? existing.rateToBase, active: (fields.active as boolean) ?? existing.active, source: 'MANUAL' } },
      ip: clientIp(req),
    });
    return ok(updated);
  } catch (e) { return handleApiError(e); }
}

async function DELETE_impl(req: NextRequest) {
  try {
    const user = await requirePermission('currency.update');
    const code = (new URL(req.url).searchParams.get('code') ?? '').toUpperCase();
    const existing = await prisma.currency.findUnique({ where: { code } });
    if (!existing) return fail(404, 'NOT_FOUND');
    if (existing.isBase) return fail(422, 'BASE_LOCKED_TO_SAR');
    await prisma.currency.delete({ where: { code } });
    await audit({ userId: user.id, tenantId: user.tenantId, action: 'DELETE', entity: 'Currency', entityId: code, ip: clientIp(req) });
    return ok({ deleted: true });
  } catch (e) { return handleApiError(e); }
}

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
