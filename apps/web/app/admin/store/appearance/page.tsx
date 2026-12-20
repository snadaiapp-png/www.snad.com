import { getSessionUser } from '@/lib/auth/session';
import { hasPermission } from '@/lib/security/permissions';
import AppearanceClient from '@/components/admin/store/appearance-client';

export default async function AppearancePage() {
  const user = await getSessionUser();
  if (!hasPermission(user?.role ?? '', 'store.appearance.update')) {
    return <p className="card p-4 text-sm font-bold text-red-600">FORBIDDEN: store.appearance.update</p>;
  }
  return <AppearanceClient rtl={user?.locale !== 'en'} />;
}
