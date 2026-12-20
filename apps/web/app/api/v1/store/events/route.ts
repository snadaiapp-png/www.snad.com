import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { ok, parseBody, handleApiError } from '@/lib/api/http';
import { track, EVENT_TYPES, getTrackKey } from '@/lib/commerce/tracking';

// Journey event collector (§27) — type-whitelisted, minimal, no PII.
const schema = z.object({
  slug: z.string().min(1),
  type: z.enum(EVENT_TYPES),
  productId: z.string().optional().nullable(),
  meta: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const { slug, type, productId, meta } = parsed.data;
    const tenant = await prisma.tenant.findUnique({ where: { slug } });
    if (!tenant || tenant.status !== 'ACTIVE') return ok({ tracked: false });
    const sessionKey = await getTrackKey();
    await track(tenant.id, type, { sessionKey, productId: productId ?? null, meta });
    return ok({ tracked: true });
  } catch (e) { return handleApiError(e); }
}
