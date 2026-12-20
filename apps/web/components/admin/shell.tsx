'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { Dict } from '@/lib/i18n';
import { apiFetch } from '@/lib/client/api';
import BrandLogo from '@/components/ui/brand-logo';
import { ToastHost } from '@/components/ui/flash';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';

export type AdminNavPermissions = {
  content: boolean; media: boolean; branding: boolean; pricing: boolean;
  contacts: boolean; email: boolean; social: boolean; seo: boolean;
  platform: boolean; users: boolean; roles: boolean; audit: boolean; store: boolean;
};

type Props = {
  d: Dict; locale: string; adminName: string; adminEmail: string; role: string;
  perms: AdminNavPermissions; logoSrc?: string | null;
  children: React.ReactNode;
};

const ICONS: Record<string, string> = {
  dashboard: 'M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 8h6V4h-6z',
  content: 'M6 2h9l4 4v16H6zM9 9h7M9 13h7M9 17h5',
  media: 'M4 5h16v14H4zM4 15l4-4 3 3 4-5 5 6',
  branding: 'M12 3l2.5 5.5L20 10l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-1.5z',
  pricing: 'M12 3v18M7 7h7a3 3 0 010 6H9a3 3 0 000 6h8',
  messages: 'M4 5h16v12H8l-4 4z',
  email: 'M4 6h16v12H4zM4 7l8 6 8-6',
  social: 'M18 8a3 3 0 100-6 3 3 0 000 6zM6 15a3 3 0 100-6 3 3 0 000 6zM18 22a3 3 0 100-6 3 3 0 000 6zM8.6 10.5l6.8-4M8.6 13.5l6.8 4',
  seo: 'M11 19a8 8 0 100-16 8 8 0 000 16zM21 21l-4.35-4.35',
  tenants: 'M3 21h18M5 21V7l7-4 7 4v14M9 9h2M13 9h2M9 13h2M13 13h2M9 17h6',
  users: 'M16 21v-2a4 4 0 00-8 0v2M12 11a4 4 0 100-8 4 4 0 000 8zM22 21v-2a4 4 0 00-3-3.87M6 11a4 4 0 100-8',
  roles: 'M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7zM9 12l2 2 4-4',
  audit: 'M12 8v5l3 3M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  store: 'M4 7h16l-1.5-4h-13zM4 7v13h16V7M9 11v5M15 11v5',
};

function NavIcon({ name }: { name: string }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden className="shrink-0">
      <path d={ICONS[name] ?? ICONS.dashboard} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function AdminShell({ d, locale, adminName, adminEmail, role, perms, logoSrc, children }: Props) {
  const rtl = locale === 'ar';
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const ac = d.ac;

  useEffect(() => { setMobileOpen(false); }, [pathname]);

  const groups: { label: string; items: { href: string; label: string; icon: string; show: boolean }[] }[] = [
    {
      label: ac.groupSite,
      items: [
        { href: '/admin', label: ac.navDashboard, icon: 'dashboard', show: true },
        { href: '/admin/content', label: ac.navContent, icon: 'content', show: perms.content },
        { href: '/admin/media', label: ac.navMedia, icon: 'media', show: perms.media },
        { href: '/admin/settings/branding', label: ac.navBranding, icon: 'branding', show: perms.branding },
        { href: '/admin/settings/contact', label: ac.navContactSettings, icon: 'tenants', show: perms.branding || perms.platform },
        { href: '/admin/seo', label: ac.navSeo, icon: 'seo', show: perms.seo },
      ],
    },
    {
      label: rtl ? 'المتجر' : 'Store',
      items: [
        { href: '/admin/store', label: rtl ? 'مركز إدارة المتجر' : 'Store Control Center', icon: 'store', show: perms.store },
      ],
    },
    {
      label: ac.groupComms,
      items: [
        { href: '/admin/messages', label: ac.navMessages, icon: 'messages', show: perms.contacts },
        { href: '/admin/email', label: ac.navEmail, icon: 'email', show: perms.email },
        { href: '/admin/social', label: ac.navSocial, icon: 'social', show: perms.social },
        { href: '/admin/pricing', label: ac.navPricing, icon: 'pricing', show: perms.pricing },
      ],
    },
    {
      label: ac.groupPlatform,
      items: [
        { href: '/admin/tenants', label: ac.navTenants, icon: 'tenants', show: perms.platform },
        { href: '/admin/users', label: ac.navUsers, icon: 'users', show: perms.platform },
        { href: '/admin/roles', label: ac.navRoles, icon: 'roles', show: perms.roles },
        { href: '/admin/audit', label: ac.navAudit, icon: 'audit', show: perms.audit },
      ],
    },
  ];

  async function logout() {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  function switchLocale() {
    document.cookie = `sanad_locale=${rtl ? 'en' : 'ar'};path=/;max-age=31536000`;
    router.refresh();
  }

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-4 py-4">
        <BrandLogo height={36} priority src={logoSrc} />
        <div>
          <p className="text-sm font-black text-white">{ac.center}</p>
          <p className="text-[10px] font-bold uppercase tracking-widest text-white/40">SNAD</p>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto pb-4" aria-label={ac.center}>
        {groups.map((g) => {
          const items = g.items.filter((i) => i.show);
          if (items.length === 0) return null;
          return (
            <div key={g.label}>
              <p className="nav-group">{g.label}</p>
              {items.map((item) => {
                const active = item.href === '/admin' ? pathname === '/admin' : pathname.startsWith(item.href);
                return (
                  <Link key={item.href} href={item.href} className={active ? 'nav-link-active' : 'nav-link'} aria-current={active ? 'page' : undefined}>
                    <NavIcon name={item.icon} />
                    {item.label}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>
      <div className="border-t border-white/10 px-4 py-3">
        <p className="text-xs font-bold text-white">{adminName}</p>
        <p className="text-[10px] text-white/40" dir="ltr">{adminEmail}</p>
        <p className="mt-1 text-[10px] font-bold text-sanad-300">{role}</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-ink-50" dir={rtl ? 'rtl' : 'ltr'}>
      <ToastHost />
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 hidden w-64 bg-ink-900 lg:block" aria-label="Admin sidebar">
        {sidebarContent}
      </aside>
      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-ink-900/60" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 w-72 bg-ink-900 shadow-xl">{sidebarContent}</aside>
        </div>
      ) : null}

      <div className="lg:ms-64">
        <header className="sticky top-0 z-30 border-b border-ink-100 bg-white/90 backdrop-blur">
          <div className="flex h-14 items-center justify-between px-4">
            <div className="flex items-center gap-3">
              <button className="btn-ghost btn-sm lg:hidden" onClick={() => setMobileOpen(true)} aria-label="menu">☰</button>
              <p className="text-sm font-extrabold text-ink-900">{ac.center}</p>
            </div>
            <div className="flex items-center gap-2">
              <LocaleSwitcherClient locale={locale as 'ar' | 'en'} className="chip" />
              <Link href="/" className="btn-ghost btn-sm">{d.nav.store}</Link>
              <button onClick={logout} className="btn-ghost btn-sm">{d.nav.logout}</button>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
      </div>
    </div>
  );
}
