import { redirect } from 'next/navigation';
import { getDict } from '@/lib/locale-server';
import { gatePage } from '@/lib/auth/page-gate';
import MediaClient from '@/components/admin/media-client';

export const metadata = { title: 'Admin — Media Library' };

export default async function AdminMediaPage() {
  await gatePage('media.view');
  const { d, locale } = await getDict();
  return <MediaClient d={d} locale={locale} />;
}
