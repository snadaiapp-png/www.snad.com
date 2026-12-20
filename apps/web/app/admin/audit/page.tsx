import { redirect } from 'next/navigation';
import { getDict } from '@/lib/locale-server';
import { gatePage } from '@/lib/auth/page-gate';
import AuditClient from '@/components/admin/audit-client';

export const metadata = { title: 'Admin — Audit Log' };

export default async function AdminAuditPage() {
  await gatePage('audit.view');
  const { d, locale } = await getDict();
  return <AuditClient d={d} locale={locale} />;
}
