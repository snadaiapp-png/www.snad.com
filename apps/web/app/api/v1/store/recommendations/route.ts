import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { storeTenantBySlug } from '@/lib/auth/session';
import { ok, fail, handleApiError } from '@/lib/api/http';
import { recommendForProduct, recommendForSession } from '@/lib/commerce/recommendations';
import { getTrackKey } from '@/lib/commerce/tracking';

// Recommendations (§7) — session-aware; no invented data, no sensitive profiling.
async function GET_impl(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const slug = url.searchParams.get('slug') ?? '';
    const tenant = await storeTenantBySlug(slug);
    if (!tenant || tenant.status !== 'ACTIVE') return fail(404, 'STORE_NOT_AVAILABLE');
    const productId = url.searchParams.get('product') ?? '';
    const limit = Math.min(8, Math.max(1, Number(url.searchParams.get('limit') ?? '4') || 4));
    if (productId) {
      const recs = await recommendForProduct(tenant.id, productId, limit);
      return ok({ recommendations: recs.map((r) => ({ ...r, card: r.card })) });
    }
    const sessionKey = await getTrackKey();
    const recs = await recommendForSession(tenant.id, sessionKey, limit);
    return ok({ recommendations: recs.map((r) => ({ ...r, card: r.card })) });
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}
