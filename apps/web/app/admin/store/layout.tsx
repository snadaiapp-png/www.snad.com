import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth/session';
import { hasPermission } from '@/lib/security/permissions';
import StoreSubNav from '@/components/admin/store/store-subnav';

export const metadata = { title: 'Store Control Center' };

/** Admin → Store layout gate: every store page requires store.read (§35). */
export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect('/login?next=/admin/store');
  if (!hasPermission(user.role, 'store.read')) redirect('/admin');
  const rtl = user.locale !== 'en';
  return (
    <div>
      <StoreSubNav rtl={rtl} />
      {children}
    </div>
  );
}
