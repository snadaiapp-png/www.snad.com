import { getSessionUser } from '@/lib/auth/session';
import { hasPermission } from '@/lib/security/permissions';
import ProductsClient from '@/components/admin/store/products-client';

export default async function ProductsPage() {
  const user = await getSessionUser();
  return (
    <ProductsClient
      rtl={user?.locale !== 'en'}
      canCreate={hasPermission(user?.role ?? '', 'product.create')}
      canArchive={hasPermission(user?.role ?? '', 'product.archive')}
    />
  );
}
