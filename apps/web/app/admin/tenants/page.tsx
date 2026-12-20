import { redirect } from 'next/navigation';
import { getDict } from '@/lib/locale-server';
import { gatePage } from '@/lib/auth/page-gate';
import TenantsClient from '@/components/admin/tenants-client';

export const metadata = { title: 'Admin — Tenants' };

export default async function AdminTenantsPage() {
  await gatePage('admin.platform');
  const { d, locale } = await getDict();
  return <TenantsClient d={d} locale={locale} />;
}
