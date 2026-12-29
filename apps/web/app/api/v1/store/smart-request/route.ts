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
    // No matching product → honest escalation: capture as a lead (real sales follow-up)
    if (result.matches.length === 0 && contact?.name) {
      await prisma.lead.create({
        data: {
          tenantId: tenant.id, name: contact.name.slice(0, 120), email: contact.email || null,
          phone: contact.phone || null, source: 'WEBSITE', status: 'NEW', score: 20,
          notes: `Smart Request (no catalog match): ${text.slice(0, 400)}`,
        },
      });
    }
    return ok(result);
  } catch (e) { return handleApiError(e); }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
