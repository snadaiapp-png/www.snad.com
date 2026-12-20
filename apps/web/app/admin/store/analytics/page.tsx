import { getSessionUser } from '@/lib/auth/session';
import AnalyticsClient from '@/components/admin/store/analytics-client';

export default async function AnalyticsPage() {
  const user = await getSessionUser();
  return <AnalyticsClient rtl={user?.locale !== 'en'} />;
}
