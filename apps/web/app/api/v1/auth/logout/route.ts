import { NextRequest, NextResponse } from 'next/server';
import { destroySession, getSessionUser, clientIp, SESSION_COOKIE } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { handleApiError } from '@/lib/api/http';

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    await destroySession();
    if (user) {
      await audit({ tenantId: user.tenantId, userId: user.id, action: 'LOGOUT', entity: 'User', entityId: user.id, ip: clientIp(req) });
    }
    const res = NextResponse.json({ ok: true, data: { loggedOut: true } });
    // Deterministic cookie deletion on the response itself
    res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
    return res;
  } catch (e) {
    return handleApiError(e);
  }
}
