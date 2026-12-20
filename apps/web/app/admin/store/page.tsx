import { getSessionUser } from '@/lib/auth/session';
import StoreOverview from '@/components/admin/store/overview-client';

export default async function StoreOverviewPage() {
  const user = await getSessionUser();
  return <StoreOverview rtl={user?.locale !== 'en'} />;
}
