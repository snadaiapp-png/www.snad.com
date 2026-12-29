import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { storeTenantBySlug } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { smartRequest } from '@/lib/commerce/assistant-commerce';
import { track, getTrackKey } from '@/lib/commerce/tracking';

// Smart Request (§32): "أحتاج نظام إدارة لمتجرين مع تدريب ودعم" → structured
// requirements → suggestions restricted to REAL catalog products.
const schema = z.object({
  slug: z.string().min(1),
  text: z.string().min(5).max(1000),
  contact: z.object({
    name: z.string().max(120).optional(),
    email: z.string().email().max(190).optional().or(z.literal('')),
    phone: z.string().max(30).optional().or(z.literal('')),
  }).optional(),
});

async function POST_impl(req: NextRequest) {
  try {
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const { slug, text, contact } = parsed.data;
    const tenant = await storeTenantBySlug(slug);
    if (!tenant || tenant.status !== 'ACTIVE' || !tenant.storefrontEnabled) return fail(404, 'STORE_NOT_AVAILABLE');
    const result = await smartRequest(tenant.id, text);
    const sessionKey = await getTrackKey();
    await track(tenant.id, 'smart_request', { sessionKey, meta: { matched: result.matches.length } });
    // No matching product → honest escalation: capture as a lead (real sales
    // follow-up). 16D-R: Lead is a PRIVATE table — the insert goes through the
    // SECURITY DEFINER bounded to the DB-validated storefront tenant.
    if (result.matches.length === 0 && contact?.name) {
      await prisma.$queryRaw<{ payload: string | null }[]>`
        SELECT sanad_store_lead_create(
          ${slug}::text, ${contact.name}::text, ${contact.email || null}::text,
          ${contact.phone || null}::text,
          ${`Smart Request (no catalog match): ${text.slice(0, 400)}`}::text) AS payload`;
    }
    return ok(result);
  } catch (e) { return handleApiError(e); }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
