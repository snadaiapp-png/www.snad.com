import { getSessionUser } from '@/lib/auth/session';
import { hasPermission } from '@/lib/security/permissions';
import PaymentsClient from '@/components/admin/store/payments-client';

export default async function PaymentsPage() {
  const user = await getSessionUser();
  return <PaymentsClient rtl={user?.locale !== 'en'} canManage={hasPermission(user?.role ?? '', 'settings.manage')} />;
}
