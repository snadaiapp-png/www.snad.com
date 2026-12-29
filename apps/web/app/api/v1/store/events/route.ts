import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { storeTenantBySlug } from '@/lib/auth/session';
import { ok, parseBody, handleApiError } from '@/lib/api/http';
import { track, EVENT_TYPES, getTrackKey } from '@/lib/commerce/tracking';

// Journey event collector (§27) — type-whitelisted, minimal, no PII.
const schema = z.object({
  slug: z.string().min(1),
  type: z.enum(EVENT_TYPES),
  productId: z.string().optional().nullable(),
  meta: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});

async function POST_impl(req: NextRequest) {
  try {
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const { slug, type, productId, meta } = parsed.data;
    const tenant = await storeTenantBySlug(slug);
    if (!tenant || tenant.status !== 'ACTIVE') return ok({ tracked: false });
    const sessionKey = await getTrackKey();
    await track(tenant.id, type, { sessionKey, productId: productId ?? null, meta });
    return ok({ tracked: true });
  } catch (e) { return handleApiError(e); }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
