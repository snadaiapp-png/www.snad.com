import { getSessionUser } from '@/lib/auth/session';
import ShippingClient from '@/components/admin/store/shipping-client';

export default async function ShippingPage() {
  const user = await getSessionUser();
  return <ShippingClient rtl={user?.locale !== 'en'} />;
}
