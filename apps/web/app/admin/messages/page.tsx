import { redirect } from 'next/navigation';
import { getDict } from '@/lib/locale-server';
import { gatePage } from '@/lib/auth/page-gate';
import MessagesClient from '@/components/admin/messages-client';

export const metadata = { title: 'Admin — Visitor Messages' };

export default async function AdminMessagesPage() {
  await gatePage('contacts.view');
  const { d, locale } = await getDict();
  return <MessagesClient d={d} locale={locale} />;
}
