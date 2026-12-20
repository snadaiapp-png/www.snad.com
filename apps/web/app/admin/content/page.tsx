import { redirect } from 'next/navigation';
import { getDict } from '@/lib/locale-server';
import { gatePage } from '@/lib/auth/page-gate';
import ContentClient from '@/components/admin/content-client';

export const metadata = { title: 'Admin — Content Management' };

export default async function AdminContentPage() {
  await gatePage('content.view');
  const { d, locale } = await getDict();
  return <ContentClient d={d} locale={locale} />;
}
