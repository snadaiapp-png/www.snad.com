import { redirect } from 'next/navigation';
import { getDict } from '@/lib/locale-server';
import { gatePage } from '@/lib/auth/page-gate';
import RolesClient from '@/components/admin/roles-client';

export const metadata = { title: 'Admin — Roles & Permissions' };

export default async function AdminRolesPage() {
  await gatePage('roles.view');
  const { d, locale } = await getDict();
  return <RolesClient d={d} locale={locale} />;
}
