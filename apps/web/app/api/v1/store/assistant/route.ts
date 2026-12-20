import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { storeAssistantAnswer } from '@/lib/commerce/assistant-commerce';
import { track, getTrackKey } from '@/lib/commerce/tracking';

// AI Commerce Assistant (§31) — answers from DB source-of-truth only.
const schema = z.object({
  slug: z.string().min(1),
  message: z.string().min(1).max(500),
  country: z.string().length(2).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const { slug, message, country } = parsed.data;
    const tenant = await prisma.tenant.findUnique({ where: { slug } });
    if (!tenant || tenant.status !== 'ACTIVE') return fail(404, 'STORE_NOT_AVAILABLE');
    const reply = await storeAssistantAnswer(tenant.id, message, (country ?? 'SA').toUpperCase());
    const sessionKey = await getTrackKey();
    await track(tenant.id, 'assistant_used', { sessionKey, meta: { escalated: reply.escalated ? 1 : 0 } });
    return ok(reply);
  } catch (e) { return handleApiError(e); }
}
