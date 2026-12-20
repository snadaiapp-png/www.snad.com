'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { t as tr, type Dict } from '@/lib/i18n';
import { apiFetch } from '@/lib/client/api';
import { ToastHost } from '@/components/ui/flash';

export type ShellUser = { id: string; name: string; email: string; role: string; permissions: string[]; tenantName: string | null; unread: number };

type NavItem = { href: string; key: string; icon: string; perm?: string };
type NavGroup = { labelKey: string; items: NavItem[] };

const NAV: NavGroup[] = [
  {
    labelKey: 'nav.mainGroup',
    items: [
      { href: '/dashboard', key: 'nav.dashboard', icon: 'M3 12h4l2 5 4-10 2 5h6', perm: 'dashboard.view' },
      { href: '/orders', key: 'nav.orders', icon: 'M4 6h16M4 12h16M4 18h10', perm: 'orders.view' },
      { href: '/products', key: 'nav.products', icon: 'M4 4h16v6H4zM4 14h16v6H4z', perm: 'products.view' },
      { href: '/categories', key: 'nav.categories', icon: 'M3 7h8v4H3zM13 7h8v4h-8zM3 15h8v4H3zM13 15h8v4h-8z', perm: 'categories.view' },
      { href: '/customers', key: 'nav.customers', icon: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-4 4-6 8-6s7 2 8 6', perm: 'customers.view' },
    ],
  },
  {
    labelKey: 'nav.crmGroup',
    items: [
      { href: '/leads', key: 'nav.leads', icon: 'M13 3L4 14h6l-1 7 9-11h-6z', perm: 'leads.view' },
      { href: '/opportunities', key: 'nav.opportunities', icon: 'M3 17l6-6 4 4 8-8', perm: 'opportunities.view' },
      { href: '/quotations', key: 'nav.quotations', icon: 'M6 2h9l4 4v16H6zM9 9h7M9 13h7M9 17h4', perm: 'quotations.view' },
      { href: '/sales', key: 'nav.sales', icon: 'M4 20V10M10 20V4M16 20v-7', perm: 'quotations.view' },
      { href: '/invoices', key: 'nav.invoices', icon: 'M5 3h14v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', perm: 'invoices.view' },
    ],
  },
  {
    labelKey: 'nav.supportGroup',
    items: [
      { href: '/tickets', key: 'nav.tickets', icon: 'M12 21c-4 0-7-3-7-7 0-6 3-9 7-9s7 3 7 9c0 4-3 7-7 7zM9 11h.01M15 11h.01M9 15c1 1 2 1.5 3 1.5s2-.5 3-1.5', perm: 'tickets.view' },
      { href: '/ai', key: 'nav.ai', icon: 'M12 3v3M12 18v3M3 12h3M18 12h3M12 8a4 4 0 100 8 4 4 0 000-8z', perm: 'ai.use' },
    ],
  },
  {
    labelKey: 'nav.platformGroup',
    items: [
      { href: '/marketplace', key: 'nav.marketplace', icon: 'M3 8l4-5h10l4 5M3 8h18v4H3zM5 12v8h14v-8', perm: 'marketplace.view' },
      { href: '/integrations', key: 'nav.integrations', icon: 'M9 3v6M15 15v6M6 6h6v6H6zM12 12h6v6h-6z', perm: 'integrations.view' },
      { href: '/reports', key: 'nav.reports', icon: 'M4 20V10M10 20V4M16 20v-7M21 20H3', perm: 'reports.view' },
      { href: '/audit', key: 'nav.audit', icon: 'M12 8v4l3 3M12 21a9 9 0 110-18 9 9 0 010 18z', perm: 'audit.view' },
      { href: '/notifications', key: 'nav.notifications', icon: 'M18 16V11a6 6 0 10-12 0v5l-2 3h16zM10 21a2 2 0 004 0', perm: 'notifications.view' },
      { href: '/users', key: 'nav.users', icon: 'M8 11a3 3 0 100-6 3 3 0 000 6zM2 21c1-4 3-6 6-6s5 2 6 6M16 7a3 3 0 110 6M17 14c3 .5 4 3 5 7', perm: 'users.view' },
      { href: '/roles', key: 'nav.roles', icon: 'M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7zM9 12l2 2 4-4', perm: 'roles.view' },
      { href: '/settings', key: 'nav.settings', icon: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12a7 7 0 01-.1 1.2l2 1.5-2 3.4-2.3-.9a7 7 0 01-2 1.2L14 21h-4l-.6-2.6a7 7 0 01-2-1.2l-2.3.9-2-3.4 2-1.5A7 7 0 015 12', perm: 'settings.view' },
      { href: '/profile', key: 'nav.profile', icon: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-4 4-6 8-6s7 2 8 6', perm: 'profile.view' },
    ],
  },
];

function Icon({ path }: { path: string }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden className="shrink-0">
      <path d={path} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function AppShell({ user, d, locale, children }: { user: ShellUser; d: Dict; locale: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(user.unread);

  useEffect(() => { setOpen(false); }, [pathname]);

  const can = (perm?: string) => !perm || user.permissions.includes(perm);

  async function logout() {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  function toggleLocale() {
    document.cookie = `sanad_locale=${locale === 'en' ? 'ar' : 'en'};path=/;max-age=31536000`;
    // Full reload so all client components re-read the dictionary
    router.refresh();
    setTimeout(() => window.location.reload(), 50);
  }

  const sidebar = (
    <nav aria-label="Main navigation" className="flex h-full flex-col gap-0.5 overflow-y-auto pb-8">
      <div className="px-5 pb-2 pt-6">
        <Link href="/dashboard" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sanad-600 text-lg font-black text-white">س</span>
          <span>
            <span className="block text-base font-black leading-none text-white">{tr(d, 'common.appName')}</span>
            <span className="block text-[10px] font-bold uppercase tracking-widest text-white/50">{tr(d, 'common.appNameLatin')}</span>
          </span>
        </Link>
        {user.tenantName ? <p className="mt-3 truncate rounded-lg bg-white/5 px-3 py-2 text-xs font-bold text-white/70">{user.tenantName}</p> : null}
      </div>
      {NAV.map((group) => {
        const visible = group.items.filter((it) => can(it.perm));
        if (visible.length === 0) return null;
        return (
          <div key={group.labelKey}>
            <p className="nav-group">{tr(d, group.labelKey)}</p>
            {visible.map((it) => {
              const active = pathname === it.href || pathname.startsWith(it.href + '/');
              return (
                <Link key={it.href} href={it.href} className={active ? 'nav-link-active' : 'nav-link'} aria-current={active ? 'page' : undefined}>
                  <Icon path={it.icon} />
                  <span>{tr(d, it.key)}</span>
                </Link>
              );
            })}
          </div>
        );
      })}
      <div className="mt-auto px-3 pt-4">
        <button onClick={logout} className="nav-link w-full text-[#f2b8b5] hover:text-white">
          <Icon path="M15 3h4a1 1 0 011 1v16a1 1 0 01-1 1h-4M10 17l5-5-5-5M15 12H3" />
          <span>{tr(d, 'nav.logout')}</span>
        </button>
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 hidden w-60 bg-ink-900 lg:block" aria-label="Sidebar">
        {sidebar}
      </aside>

      {/* Mobile drawer */}
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-ink-900/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 w-64 bg-ink-900 shadow-xl">{sidebar}</aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col lg:ms-60">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-ink-100 bg-white/95 px-4 backdrop-blur">
          <div className="flex items-center gap-2">
            <button className="btn-ghost btn-sm lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
            </button>
            <Breadcrumbs pathname={pathname} d={d} locale={locale} />
          </div>
          <div className="flex items-center gap-2">
            <button onClick={toggleLocale} className="chip" aria-label="Switch language">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M12 21a9 9 0 110-18 9 9 0 010 18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z" stroke="currentColor" strokeWidth="1.4"/></svg>
              {tr(d, 'nav.language')}
            </button>
            <Link href="/notifications" className="relative rounded-lg p-2 text-ink-700 hover:bg-ink-100" aria-label={tr(d, 'nav.notifications')}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M18 16V11a6 6 0 10-12 0v5l-2 3h16zM10 21a2 2 0 004 0" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
              {unread > 0 ? <span className="num absolute -top-0.5 -end-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#b3372f] px-1 text-[10px] font-black text-white">{unread}</span> : null}
            </Link>
            <div className="hidden text-end sm:block">
              <p className="text-xs font-extrabold text-ink-900">{user.name}</p>
              <p className="text-[10px] font-bold uppercase text-ink-700/50">{user.role}</p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sanad-100 text-sm font-black text-sanad-700" aria-hidden>
              {user.name.slice(0, 1)}
            </span>
          </div>
        </header>
        <main className="flex-1 p-4 md:p-6">{children}</main>
        <footer className="px-6 pb-5 pt-2">
          <p className="tiny-note">{tr(d, 'common.demoDataWarning')} · PAYMENTS=OFF · G1=HOLD</p>
        </footer>
      </div>
      <ToastHost />
    </div>
  );
}

function Breadcrumbs({ pathname, d, locale }: { pathname: string; d: Dict; locale: string }) {
  const parts = pathname.split('/').filter(Boolean);
  const items = parts.map((p, i) => ({ href: '/' + parts.slice(0, i + 1).join('/'), label: tr(d, `nav.${p}`) === `nav.${p}` ? decodeURIComponent(p) : tr(d, `nav.${p}`) }));
  return (
    <ol className="flex items-center gap-1.5 text-xs font-bold text-ink-700/60" aria-label="Breadcrumb">
      {items.map((item, i) => (
        <li key={item.href} className="flex items-center gap-1.5">
          {i > 0 ? <span aria-hidden className="text-ink-700/30">{locale === 'en' ? '/' : '‹'}</span> : null}
          {i === items.length - 1 ? (
            <span className="text-ink-900">{item.label}</span>
          ) : (
            <a href={item.href} className="hover:text-sanad-600">{item.label}</a>
          )}
        </li>
      ))}
    </ol>
  );
}
