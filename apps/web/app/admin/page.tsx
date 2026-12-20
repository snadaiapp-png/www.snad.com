import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth/session';
import { getDict } from '@/lib/locale-server';
import AdminClient from '@/components/modules/admin-console';

export const metadata = { title: 'Platform Admin' };

export default async function AdminPage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  if (user.role !== 'PLATFORM_ADMIN') redirect('/dashboard');
  const { d, locale } = await getDict();
  return <AdminClient d={d} locale={locale} adminName={user.name} />;
}
