import { getSessionUser } from '@/lib/auth/session';
import { hasPermission } from '@/lib/security/permissions';
import OrdersClient from '@/components/admin/store/orders-client';

export default async function OrdersPage() {
  const user = await getSessionUser();
  return <OrdersClient rtl={user?.locale !== 'en'} canUpdate={hasPermission(user?.role ?? '', 'order.update')} />;
}
