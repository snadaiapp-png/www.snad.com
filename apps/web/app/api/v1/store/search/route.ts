import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { storeTenantBySlug } from '@/lib/auth/session';
import { ok, fail, handleApiError } from '@/lib/api/http';
import { suggestionsFor, searchCatalog } from '@/lib/commerce/search';

// Smart search endpoint — suggestions + normalized bilingual results.
async function GET_impl(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const slug = url.searchParams.get('slug') ?? '';
    const q = url.searchParams.get('q')?.trim() ?? '';
    if (!slug) return fail(422, 'SLUG_REQUIRED');
    const tenant = await storeTenantBySlug(slug);
    if (!tenant || tenant.status !== 'ACTIVE') return fail(404, 'STORE_NOT_AVAILABLE');
    if (!q) return ok({ suggestions: [], products: [], total: 0 });
    const [suggestions, results] = await Promise.all([
      suggestionsFor(tenant.id, q, 6),
      searchCatalog(tenant.id, { q, pageSize: 8 }),
    ]);
    return ok({ suggestions, products: results.products, total: results.total });
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}
