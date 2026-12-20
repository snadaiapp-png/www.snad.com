import { redirect } from 'next/navigation';
import { getDict } from '@/lib/locale-server';
import { gatePage } from '@/lib/auth/page-gate';
import EmailClient from '@/components/admin/email-client';

export const metadata = { title: 'Admin — Email Integration' };

export default async function AdminEmailPage() {
  await gatePage('email.view');
  const { d, locale } = await getDict();
  return <EmailClient d={d} locale={locale} />;
}
