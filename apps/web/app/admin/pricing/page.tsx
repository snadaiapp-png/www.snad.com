import { redirect } from 'next/navigation';
import { getDict } from '@/lib/locale-server';
import { gatePage } from '@/lib/auth/page-gate';
import PricingClient from '@/components/admin/pricing-client';

export const metadata = { title: 'Admin — Pricing Management' };

export default async function AdminPricingPage() {
  await gatePage('pricing.view');
  const { d, locale } = await getDict();
  return <PricingClient d={d} locale={locale} />;
}
