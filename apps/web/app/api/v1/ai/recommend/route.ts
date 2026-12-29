import { NextRequest } from 'next/server';
import { withRequestScope } from '@/lib/db';
import { requireTenantUser } from '@/lib/auth/session';
import { ok, fail, handleApiError } from '@/lib/api/http';
import { recommendForCustomer } from '@/lib/ai/recommend';

async function GET_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('ai.use');
    const customerId = new URL(req.url).searchParams.get('customerId') ?? '';
    if (!customerId) return fail(422, 'CUSTOMER_ID_REQUIRED');
    const recs = await recommendForCustomer(user.tenantId!, customerId);
    return ok({ customerId, items: recs });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}
