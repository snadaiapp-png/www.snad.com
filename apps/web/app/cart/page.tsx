import { quotesOnly } from '@/lib/commerce/store-mode';
import CartView from '@/components/modules/commerce/cart-view';

// ORDER 17-R2 §5: page-level metadata streams into <body> on this route,
// which Lighthouse's meta-description audit (document.head) cannot see; the
// ROOT layout's description renders in <head> and covers the storefront.

export const dynamic = 'force-dynamic';

export default function CartPage() {
  return <CartView rfqOnly={quotesOnly()} />;
}
