import { getSessionUser } from '@/lib/auth/session';
import CartsClient from '@/components/admin/store/carts-client';

export default async function AbandonedCartsPage() {
  const user = await getSessionUser();
  return <CartsClient rtl={user?.locale !== 'en'} kind="abandoned" />;
}
