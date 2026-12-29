import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { requirePermission, clientIp, resolveStoreTenantId } from '@/lib/auth/session';
import { audit } from '@/lib/audit';

// Shipping engine config (Admin → Store → Shipping): zones + methods.
// Provider-calculated rates remain NOT CONNECTED until a provider API is live.
async function GET_impl() {
  try {
    await requirePermission('store.read');
    const zones = await prisma.shippingZone.findMany({
      orderBy: { position: 'asc' },
      include: { methods: { orderBy: { position: 'asc' } } },
    });
    return ok({
      zones,
      providerStatus: 'NOT_CONNECTED', // honest integration state (§20-style disclosure for rates API)
      providerBlocker: 'Shipping provider API credentials not configured — fixed/weight/order-value rules only',
    });
  } catch (e) { return handleApiError(e); }
}

const zoneSchema = z.object({ nameAr: z.string().min(2).max(80), nameEn: z.string().min(2).max(80), countries: z.string().max(500), active: z.boolean().optional(), position: z.number().int().optional() });
const methodSchema = z.object({
  zoneId: z.string().min(1),
  nameAr: z.string().min(2).max(80), nameEn: z.string().min(2).max(80),
  type: z.enum(['FIXED', 'FREE', 'WEIGHT', 'ORDER_VALUE']),
  cost: z.number().nonnegative(),
  costPerKg: z.number().nonnegative().optional().nullable(),
  freeOver: z.number().nonnegative().optional().nullable(),
  minOrderValue: z.number().nonnegative().optional().nullable(),
  etaMinDays: z.number().int().min(0).max(90),
  etaMaxDays: z.number().int().min(0).max(90),
  active: z.boolean().optional(),
  position: z.number().int().optional(),
});
const bodySchema = z.union([z.object({ kind: z.literal('zone'), id: z.string().optional() }).and(zoneSchema.partial()), z.object({ kind: z.literal('method'), id: z.string().optional() }).and(methodSchema.partial())]);

async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('shipping.update');
    const parsed = await parseBody(req, bodySchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data as { kind: 'zone' | 'method' } & Record<string, unknown>;
    if (d.kind === 'zone') {
      const zone = await prisma.shippingZone.create({ data: { tenantId: await resolveStoreTenantId(user), nameAr: d.nameAr as string, nameEn: d.nameEn as string, countries: d.countries as string, active: (d.active as boolean) ?? true, position: (d.position as number) ?? 0 } });
      await audit({ tenantId: await resolveStoreTenantId(user), userId: user.id, action: 'CREATE', entity: 'ShippingZone', entityId: zone.id, meta: { name: d.nameAr, countries: d.countries }, ip: clientIp(req) });
      return ok(zone, 201);
    }
    const zone = await prisma.shippingZone.findFirst({ where: { id: d.zoneId as string, tenantId: await resolveStoreTenantId(user) } });
    if (!zone) return fail(404, 'ZONE_NOT_FOUND');
    if ((d.etaMaxDays as number) < (d.etaMinDays as number)) return fail(422, 'ETA_WINDOW_INVALID');
    const method = await prisma.shippingMethod.create({
      data: {
        zoneId: d.zoneId as string,
        nameAr: d.nameAr as string, nameEn: d.nameEn as string,
        type: d.type as string, cost: d.cost as number,
        costPerKg: (d.costPerKg as number | null) ?? null,
        freeOver: (d.freeOver as number | null) ?? null,
        minOrderValue: (d.minOrderValue as number | null) ?? null,
        etaMinDays: d.etaMinDays as number, etaMaxDays: d.etaMaxDays as number,
        active: (d.active as boolean) ?? true, position: (d.position as number) ?? 0,
      },
    });
    await audit({ tenantId: await resolveStoreTenantId(user), userId: user.id, action: 'CREATE', entity: 'ShippingMethod', entityId: method.id, meta: { name: d.nameAr, type: d.type, cost: d.cost, eta: [d.etaMinDays, d.etaMaxDays] }, ip: clientIp(req) });
    return ok(method, 201);
  } catch (e) { return handleApiError(e); }
}

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requirePermission('shipping.update');
    const parsed = await parseBody(req, bodySchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data as { kind: 'zone' | 'method'; id?: string } & Record<string, unknown>;
    if (!d.id) return fail(422, 'ID_REQUIRED');
    const { kind, id, ...fields } = d;
    if (kind === 'zone') {
      const existing = await prisma.shippingZone.findFirst({ where: { id, tenantId: await resolveStoreTenantId(user) } });
      if (!existing) return fail(404, 'NOT_FOUND');
      const updated = await prisma.shippingZone.update({ where: { id }, data: fields });
      await audit({ tenantId: await resolveStoreTenantId(user), userId: user.id, action: 'UPDATE', entity: 'ShippingZone', entityId: id, meta: { oldValue: { countries: existing.countries, active: existing.active }, newValue: fields }, ip: clientIp(req) });
      return ok(updated);
    }
    const existing = await prisma.shippingMethod.findFirst({ where: { id, zone: { tenantId: await resolveStoreTenantId(user) } } });
    if (!existing) return fail(404, 'NOT_FOUND');
    if (fields.etaMaxDays != null && fields.etaMinDays != null && (fields.etaMaxDays as number) < (fields.etaMinDays as number)) return fail(422, 'ETA_WINDOW_INVALID');
    const updated = await prisma.shippingMethod.update({ where: { id }, data: fields });
    await audit({ tenantId: await resolveStoreTenantId(user), userId: user.id, action: 'UPDATE', entity: 'ShippingMethod', entityId: id, meta: { oldValue: { cost: existing.cost, etaMin: existing.etaMinDays, etaMax: existing.etaMaxDays, active: existing.active }, newValue: fields }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) { return handleApiError(e); }
}

async function DELETE_impl(req: NextRequest) {
  try {
    const user = await requirePermission('shipping.update');
    const url = new URL(req.url);
    const kind = url.searchParams.get('kind');
    const id = url.searchParams.get('id') ?? '';
    if (kind === 'zone') {
      const existing = await prisma.shippingZone.findFirst({ where: { id, tenantId: await resolveStoreTenantId(user) } });
      if (!existing) return fail(404, 'NOT_FOUND');
      await prisma.shippingZone.delete({ where: { id } });
      await audit({ tenantId: await resolveStoreTenantId(user), userId: user.id, action: 'DELETE', entity: 'ShippingZone', entityId: id, ip: clientIp(req) });
      return ok({ deleted: true });
    }
    const existing = await prisma.shippingMethod.findFirst({ where: { id, zone: { tenantId: await resolveStoreTenantId(user) } } });
    if (!existing) return fail(404, 'NOT_FOUND');
    await prisma.shippingMethod.delete({ where: { id } });
    await audit({ tenantId: await resolveStoreTenantId(user), userId: user.id, action: 'DELETE', entity: 'ShippingMethod', entityId: id, ip: clientIp(req) });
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
