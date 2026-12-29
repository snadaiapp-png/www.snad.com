import { NextRequest } from 'next/server';
import { withRequestScope } from '@/lib/db';
import { ok, handleApiError } from '@/lib/api/http';
import { requirePermission, resolveStoreTenantId } from '@/lib/auth/session';
import { storeAnalytics } from '@/lib/commerce/analytics';

// Store Analytics (§30) — every number from real events/orders.
async function GET_impl(req: NextRequest) {
  try {
    const user = await requirePermission('store.read');
    const days = Math.min(90, Math.max(7, Number(new URL(req.url).searchParams.get('days') ?? '30') || 30));
    const tenantId = await resolveStoreTenantId(user, new URL(req.url));
    const data = await storeAnalytics(tenantId, days);
    return ok(data);
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}
