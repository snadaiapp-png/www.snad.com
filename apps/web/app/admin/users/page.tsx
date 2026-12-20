import { redirect } from 'next/navigation';
import { getDict } from '@/lib/locale-server';
import { gatePage } from '@/lib/auth/page-gate';
import UsersClient from '@/components/admin/users-client';

export const metadata = { title: 'Admin — Platform Users' };

export default async function AdminUsersPage() {
  await gatePage('admin.platform');
  const { d, locale } = await getDict();
  return <UsersClient d={d} locale={locale} />;
}
