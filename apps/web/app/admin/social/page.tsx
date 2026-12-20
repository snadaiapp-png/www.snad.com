import { redirect } from 'next/navigation';
import { getDict } from '@/lib/locale-server';
import { gatePage } from '@/lib/auth/page-gate';
import SocialClient from '@/components/admin/social-client';

export const metadata = { title: 'Admin — Social Media Center' };

export default async function AdminSocialPage() {
  await gatePage('social.view');
  const { d, locale } = await getDict();
  return <SocialClient d={d} locale={locale} />;
}
