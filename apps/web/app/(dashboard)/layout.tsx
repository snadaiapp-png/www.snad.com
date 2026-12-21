import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth/session';
import { getDict } from '@/lib/locale-server';
import { prisma } from '@/lib/db';
import { permissionsFor } from '@/lib/security/permissions';
import AppShell from '@/components/layout/app-shell';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect('/login?stale=1');
  if (user.role === 'PLATFORM_ADMIN') redirect('/admin');
  if (!user.tenantId || !user.tenant) {
    redirect(user.role === 'SITE_EDITOR' ? '/admin' : '/login?stale=1');
  }

  const { d, locale } = await getDict();
  const unread = await prisma.notification.count({ where: { tenantId: user.tenantId, read: false } });

  return (
    <AppShell
      user={{
        id: user.id, name: user.name, email: user.email, role: user.role,
        permissions: [...permissionsFor(user.role)],
        tenantName: user.tenant.name,
        unread,
      }}
      d={d}
      locale={locale}
    >
      {children}
    </AppShell>
  );
}
