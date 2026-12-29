import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, parseBody, handleApiError } from '@/lib/api/http';

async function GET_impl() {
  try {
    const user = await requireTenantUser('settings.view');
    const tenant = await prisma.tenant.findUnique({ where: { id: user.tenantId! } });
    if (!tenant) return ok(null);
    return ok({
      name: tenant.name, slug: tenant.slug, plan: tenant.plan, status: tenant.status,
      currency: tenant.currency, taxRate: tenant.taxRate, locale: tenant.locale,
      storefrontEnabled: tenant.storefrontEnabled, storeNameAr: tenant.storeNameAr, storeNameEn: tenant.storeNameEn,
    });
  } catch (e) {
    return handleApiError(e);
  }
}

const patchSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  taxRate: z.number().min(0).max(0.5).optional(),
  currency: z.enum(['SAR', 'USD', 'AED']).optional(),
  locale: z.enum(['ar', 'en']).optional(),
  storefrontEnabled: z.boolean().optional(),
  storeNameAr: z.string().min(2).max(120).optional(),
  storeNameEn: z.string().min(2).max(120).optional(),
});

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('settings.manage');
    const tenantId = user.tenantId!;
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const updated = await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        ...(d.name ? { name: d.name } : {}),
        ...(d.taxRate !== undefined ? { taxRate: d.taxRate } : {}),
        ...(d.currency ? { currency: d.currency } : {}),
        ...(d.locale ? { locale: d.locale } : {}),
        ...(d.storefrontEnabled !== undefined ? { storefrontEnabled: d.storefrontEnabled } : {}),
        ...(d.storeNameAr ? { storeNameAr: d.storeNameAr } : {}),
        ...(d.storeNameEn ? { storeNameEn: d.storeNameEn } : {}),
      },
    });
    await audit({ tenantId, userId: user.id, action: 'UPDATE', entity: 'Tenant', entityId: tenantId, meta: { fields: Object.keys(d) }, ip: clientIp(req) });
    return ok({ name: updated.name, taxRate: updated.taxRate, currency: updated.currency, locale: updated.locale, storefrontEnabled: updated.storefrontEnabled });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}
