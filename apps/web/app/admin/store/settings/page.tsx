import { getSessionUser } from '@/lib/auth/session';
import { hasPermission } from '@/lib/security/permissions';
import StoreSettingsClient from '@/components/admin/store/settings-client';

export default async function StoreSettingsPage() {
  const user = await getSessionUser();
  return <StoreSettingsClient rtl={user?.locale !== 'en'} canManage={hasPermission(user?.role ?? '', 'settings.manage')} />;
}
