import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { ok, parseBody, handleApiError } from '@/lib/api/http';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { getStoreSettings } from '@/lib/commerce/appearance';

// Store Settings (Admin → Store → Store Settings). PAYMENTS=OFF is a governance
// switch: this endpoint may report it but flipping it ON requires the separate
// payments authorization — the API refuses to enable gateways.
async function GET_impl() {
  try {
    await requirePermission('store.read');
    const settings = await getStoreSettings('snad-demo');
    return ok({ settings });
  } catch (e) { return handleApiError(e); }
}

const schema = z.object({
  customerNotesMax: z.number().int().min(50).max(2000).optional(),
  defaultCurrency: z.string().length(3).optional(),
  whatsappNumber: z.string().max(20).optional(),
  quoteFallbackCheckout: z.boolean().optional(),
  rfqEnabled: z.boolean().optional(),
  termsVersion: z.number().int().min(1).max(999).optional(),
  paymentMethods: z.array(z.object({
    id: z.string().max(30), nameAr: z.string().max(60), nameEn: z.string().max(60),
    status: z.enum(['ENABLED', 'DISABLED', 'NOT_CONNECTED']),
    kind: z.enum(['OFFLINE', 'GATEWAY']),
    blocker: z.string().max(200).optional(),
  })).optional(),
}).refine((d) => d.paymentMethods == null || d.paymentMethods.every((m) => m.kind === 'GATEWAY' ? m.status === 'NOT_CONNECTED' || m.status === 'DISABLED' : true), 'GATEWAYS_REMAIN_OFFLINE');

async function PUT_impl(req: NextRequest) {
  try {
    const user = await requirePermission('store.read');
    // settings.manage governs mutation of the store configuration
    const { requirePermission: rp } = await import('@/lib/auth/session');
    const admin = await rp('settings.manage');
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const current = await prisma.siteSetting.findUnique({ where: { key: 'store.settings' } });
    const oldSettings = current ? JSON.parse(current.value) : {};
    const merged = { ...oldSettings, ...parsed.data };
    await prisma.siteSetting.upsert({
      where: { key: 'store.settings' },
      create: { key: 'store.settings', value: JSON.stringify(merged), type: 'json', updatedBy: admin.email },
      update: { value: JSON.stringify(merged), updatedBy: admin.email },
    });
    if (parsed.data.paymentMethods) {
      await prisma.siteSetting.upsert({
        where: { key: 'store.paymentMethods' },
        create: { key: 'store.paymentMethods', value: JSON.stringify(parsed.data.paymentMethods), type: 'json', updatedBy: admin.email },
        update: { value: JSON.stringify(parsed.data.paymentMethods), updatedBy: admin.email },
      });
    }
    await audit({ tenantId: admin.tenantId, userId: admin.id, action: 'UPDATE', entity: 'StoreSettings', entityId: 'store.settings', meta: { oldValue: oldSettings, newValue: merged, paymentsModeLocked: 'OFF' }, ip: clientIp(req) });
    return ok(await getStoreSettings('snad-demo'));
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function PUT(...args: Parameters<typeof PUT_impl>) {
  return withRequestScope(() => PUT_impl(...args));
}
