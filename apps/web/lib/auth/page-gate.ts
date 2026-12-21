import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth/session';
import { hasPermission, type Permission } from '@/lib/security/permissions';

/**
 * Server-component page gate for the Admin Control Center.
 * NOTE: redirect() throws NEXT_REDIRECT — it must never be inside a caught
 * promise chain, or the redirect signal is swallowed (infinite-loop risk).
 */
export async function gatePage(permission: Permission): Promise<NonNullable<Awaited<ReturnType<typeof getSessionUser>>>> {
  const user = await getSessionUser();
  if (!user) redirect('/login?stale=1');
  if (!hasPermission(user.role, permission)) redirect('/admin?denied=' + encodeURIComponent(permission));
  return user;
}
