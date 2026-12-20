import { getSessionUser } from '@/lib/auth/session';
import { hasPermission } from '@/lib/security/permissions';
import QuotationsClient from '@/components/admin/store/quotations-client';

export default async function QuotationsPage() {
  const user = await getSessionUser();
  return (
    <QuotationsClient
      rtl={user?.locale !== 'en'}
      canCreate={hasPermission(user?.role ?? '', 'quote.create')}
      canApprove={hasPermission(user?.role ?? '', 'quote.approve')}
    />
  );
}
