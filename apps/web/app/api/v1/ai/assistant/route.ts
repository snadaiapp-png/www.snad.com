import { NextRequest } from 'next/server';
import { withRequestScope } from '@/lib/db';
import { z } from 'zod';
import { requireTenantUser } from '@/lib/auth/session';
import { ok, parseBody, handleApiError } from '@/lib/api/http';
import { assistantAnswer } from '@/lib/ai/assistant';

const schema = z.object({ question: z.string().min(2).max(300) });

async function POST_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('ai.use');
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const reply = await assistantAnswer(user.tenantId!, parsed.data.question);
    return ok(reply);
  } catch (e) {
    return handleApiError(e);
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
