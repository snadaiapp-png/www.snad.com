'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Sub-navigation for Admin → Store (§1) — 27 modules. */
export type StoreNavPerms = { store: boolean; appearance: boolean; currency: boolean };

const GROUPS: { label: string; items: { href: string; ar: string; en: string; badge?: string }[] }[] = [
  {
    label: 'التشغيل',
    items: [
      { href: '/admin/store', ar: 'نظرة عامة', en: 'Overview' },
      { href: '/admin/store/products', ar: 'المنتجات', en: 'Products' },
      { href: '/admin/store/categories', ar: 'التصنيفات', en: 'Categories' },
      { href: '/admin/store/collections', ar: 'المجموعات', en: 'Collections' },
      { href: '/admin/store/media', ar: 'الوسائط', en: 'Media' },
      { href: '/admin/store/videos', ar: 'الفيديوهات', en: 'Videos' },
      { href: '/admin/store/pricing', ar: 'الأسعار', en: 'Pricing' },
      { href: '/admin/store/inventory', ar: 'المخزون', en: 'Inventory' },
    ],
  },
  {
    label: 'التسويق والعروض',
    items: [
      { href: '/admin/store/offers', ar: 'العروض', en: 'Offers' },
      { href: '/admin/store/discounts', ar: 'قواعد الخصم', en: 'Discounts' },
      { href: '/admin/store/coupons', ar: 'الكوبونات', en: 'Coupons' },
      { href: '/admin/store/analytics', ar: 'التحليلات', en: 'Analytics' },
    ],
  },
  {
    label: 'العملاء والطلبات',
    items: [
      { href: '/admin/store/customers', ar: 'العملاء', en: 'Customers' },
      { href: '/admin/store/carts', ar: 'السلات', en: 'Carts' },
      { href: '/admin/store/abandoned-carts', ar: 'السلات المتروكة', en: 'Abandoned carts' },
      { href: '/admin/store/orders', ar: 'الطلبات', en: 'Orders' },
      { href: '/admin/store/quotations', ar: 'عروض السعر', en: 'Quotations' },
    ],
  },
  {
    label: 'اللوجستيات',
    items: [
      { href: '/admin/store/shipping', ar: 'الشحن', en: 'Shipping' },
      { href: '/admin/store/delivery', ar: 'التسليم', en: 'Delivery' },
      { href: '/admin/store/training', ar: 'التدريب', en: 'Training' },
      { href: '/admin/store/payments', ar: 'المدفوعات', en: 'Payments' },
    ],
  },
  {
    label: 'الإعدادات والمحتوى',
    items: [
      { href: '/admin/store/currencies', ar: 'العملات', en: 'Currencies' },
      { href: '/admin/store/taxes', ar: 'الضرائب', en: 'Taxes' },
      { href: '/admin/store/reviews', ar: 'التقييمات', en: 'Reviews' },
      { href: '/admin/store/appearance', ar: 'مظهر المتجر', en: 'Store appearance' },
      { href: '/admin/store/seo', ar: 'SEO', en: 'SEO' },
      { href: '/admin/store/settings', ar: 'إعدادات المتجر', en: 'Store settings' },
    ],
  },
];

export default function StoreSubNav({ rtl }: { rtl: boolean }) {
  const pathname = usePathname();
  return (
    <nav className="mb-4" aria-label={rtl ? 'وحدات المتجر' : 'Store modules'}>
      {GROUPS.map((g) => (
        <div key={g.label} className="mb-2">
          <p className="nav-group">{g.label}</p>
          <div className="flex flex-wrap gap-1">
            {g.items.map((it) => {
              const active = it.href === '/admin/store' ? pathname === '/admin/store' : pathname.startsWith(it.href);
              return (
                <Link key={it.href} href={it.href} className={`chip ${active ? '!bg-sanad-600 !text-white' : ''}`} aria-current={active ? 'page' : undefined}>
                  {rtl ? it.ar : it.en}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
