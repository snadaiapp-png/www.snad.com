import { NextRequest } from 'next/server';
import { withRequestScope } from '@/lib/db';
import { z } from 'zod';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { sendTestEmail } from '@/lib/mail';

const schema = z.object({ toEmail: z.string().trim().email().max(120) });

// Admin → Email → Test Send (real attempt, honest result, ledgered).
async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('email.manage');
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const result = await sendTestEmail(parsed.data.toEmail);
    await audit({
      userId: user.id, action: 'SYSTEM', entity: 'EmailDelivery', entityId: null,
      meta: { kind: 'TEST_SEND', to: parsed.data.toEmail, status: result.status }, ip: clientIp(req),
    });
    return ok(result);
  } catch (e) {
    return handleApiError(e);
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
