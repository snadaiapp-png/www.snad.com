import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth/session';
import { permissionsFor } from '@/lib/security/permissions';
import { ROLE_LABELS } from '@/lib/security/permissions';
import { getDict } from '@/lib/locale-server';
import AdminShell, { type AdminNavPermissions } from '@/components/admin/shell';
import { getBrandingAssets } from '@/lib/site-settings';

export const metadata = { title: 'Admin Control Center' };

// Server-side gate: session + role + permission-derived navigation.
// Every page/API below re-checks its own permission (defense in depth).
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect('/login?stale=1&next=/admin');
  if (user.role !== 'PLATFORM_ADMIN' && user.role !== 'SITE_EDITOR' && user.role !== 'STORE_MANAGER') redirect('/dashboard');

  const perms = permissionsFor(user.role);
  const has = (p: string) => perms.includes(p as never);
  const nav: AdminNavPermissions = {
    content: has('content.view'),
    media: has('media.view'),
    branding: has('branding.view'),
    pricing: has('pricing.view'),
    contacts: has('contacts.view'),
    email: has('email.view'),
    social: has('social.view'),
    seo: has('seo.view'),
    platform: has('admin.platform'),
    users: has('admin.platform'),
    roles: has('roles.view'),
    audit: has('audit.view'),
    store: has('store.read'),
  };

  const { d, locale } = await getDict();
  const branding = await getBrandingAssets();
  const roleLabel = user.role === 'PLATFORM_ADMIN' ? ROLE_LABELS.PLATFORM_ADMIN[locale === 'en' ? 'en' : 'ar']
    : user.role === 'STORE_MANAGER' ? ROLE_LABELS.STORE_MANAGER[locale === 'en' ? 'en' : 'ar']
    : ROLE_LABELS.SITE_EDITOR[locale === 'en' ? 'en' : 'ar'];

  return (
    <AdminShell
      d={d} locale={locale}
      adminName={user.name} adminEmail={user.email} role={roleLabel}
      perms={nav} logoSrc={branding['branding.logo.main']}
    >
      {children}
    </AdminShell>
  );
}
