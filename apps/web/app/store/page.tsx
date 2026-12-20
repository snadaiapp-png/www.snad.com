import { cookies } from 'next/headers';
import { getDict } from '@/lib/locale-server';
import StorefrontClient from '@/components/modules/storefront';

export const metadata = { title: 'SANAD Store' };

export default async function StorePage() {
  const { d, locale } = await getDict();
  const store = await cookies();
  // Default development storefront slug; cart/checkout pass it through.
  const slug = store.get('sanad_demo_slug')?.value ?? 'sanad-demo';
  return <StorefrontClient d={d} locale={locale} slug={slug} />;
}
