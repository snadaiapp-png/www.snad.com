import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth/session';
import { getDict } from '@/lib/locale-server';
import DashboardClient from '@/components/admin/dashboard-client';

export const metadata = { title: 'Admin — Dashboard' };

export default async function AdminDashboardPage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  const { d, locale } = await getDict();
  return <DashboardClient d={d} locale={locale} isSuper={user.role === 'PLATFORM_ADMIN'} />;
}
