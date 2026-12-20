import { redirect } from 'next/navigation';
import { getDict } from '@/lib/locale-server';
import { gatePage } from '@/lib/auth/page-gate';
import SettingsClient from '@/components/admin/settings-client';

export const metadata = { title: 'Admin — Contact Info' };

export default async function AdminContactPage() {
  await gatePage('branding.view');
  const { d, locale } = await getDict();
  return <SettingsClient d={d} locale={locale} group="contact" />;
}
