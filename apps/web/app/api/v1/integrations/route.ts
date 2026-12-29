import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';

// Marketplace catalog + per-tenant enablement. PAYMENTS integrations are hard-blocked.
async function GET_impl() {
  try {
    const user = await requireTenantUser('marketplace.view');
    const tenantId = user.tenantId!;
    const rows = await prisma.integration.findMany({
      where: { tenantId }, orderBy: { createdAt: 'asc' },
      select: {
        id: true, key: true, category: true, nameAr: true, nameEn: true, descAr: true, descEn: true, enabled: true,
        events: { orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, message: true, direction: true, createdAt: true } },
      },
    });
    return ok({ items: rows, paymentsMode: process.env.PAYMENTS_MODE ?? 'OFF' });
  } catch (e) {
    return handleApiError(e);
  }
}

const patchSchema = z.object({ key: z.string().min(2).max(50), enabled: z.boolean() });

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('marketplace.manage');
    const tenantId = user.tenantId!;
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { key, enabled } = parsed.data;

    const integration = await prisma.integration.findFirst({ where: { key, tenantId } });
    if (!integration) return fail(404, 'NOT_FOUND');

    // Governance: payment-related integrations stay OFF (PAYMENTS=OFF, G1=HOLD)
    if (enabled && integration.category === 'PAYMENTS_RELATED') {
      await audit({ tenantId, userId: user.id, action: 'SECURITY', entity: 'Integration', entityId: integration.id, meta: { event: 'PAYMENTS_ENABLE_BLOCKED' }, ip: clientIp(req) });
      return fail(403, 'PAYMENTS_OFF');
    }

    const updated = await prisma.integration.update({ where: { id: integration.id }, data: { enabled } });
    if (enabled) {
      await prisma.integrationEvent.create({
        data: {
          tenantId, integrationId: integration.id, direction: 'OUT',
          message: user.locale === 'en'
            ? `${integration.nameEn} enabled (sandbox mode)`
            : `تم تفعيل ${integration.nameAr} (نمط sandbox)`,
        },
      });
    }
    await audit({ tenantId, userId: user.id, action: 'UPDATE', entity: 'Integration', entityId: integration.id, meta: { key, enabled }, ip: clientIp(req) });
    return ok({ key: updated.key, enabled: updated.enabled });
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
