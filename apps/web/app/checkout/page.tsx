import { quotesOnly } from '@/lib/commerce/store-mode';
import { redirect } from 'next/navigation';
import CheckoutView from '@/components/modules/commerce/checkout-view';

export const metadata = { title: 'Checkout | SNAD Store' };

export const dynamic = 'force-dynamic';

export default function CheckoutPage() {
  if (quotesOnly()) redirect('/cart');
  return <CheckoutView />;
}
