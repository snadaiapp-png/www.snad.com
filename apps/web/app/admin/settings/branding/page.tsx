import { redirect } from 'next/navigation';
import { getDict } from '@/lib/locale-server';
import { gatePage } from '@/lib/auth/page-gate';
import SettingsClient from '@/components/admin/settings-client';

export const metadata = { title: 'Admin — Branding' };

export default async function AdminBrandingPage() {
  await gatePage('branding.view');
  const { d, locale } = await getDict();
  return <SettingsClient d={d} locale={locale} group="branding" />;
}
