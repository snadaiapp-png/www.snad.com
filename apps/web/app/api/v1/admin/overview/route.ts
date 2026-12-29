import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission } from '@/lib/auth/session';
import { ok, handleApiError } from '@/lib/api/http';
import { smtpConfigured } from '@/lib/mail';

// Admin Control Center dashboard — cross-tenant metadata ONLY.
async function GET_impl() {
  try {
    const admin = await requirePermission('dashboard.view');
    const isSuper = admin.role === 'PLATFORM_ADMIN';
    const [
      tenants, usersCount, siteEditors, ordersCount, ticketsCount, invoicesCount,
      messagesNew, messagesTotal, pages, pagesPublished, mediaCount, plansPublished,
      socialLinks, auditRecent,
    ] = await Promise.all([
      prisma.tenant.count(),
      prisma.user.count({ where: { tenantId: { not: null } } }),
      prisma.user.count({ where: { role: 'SITE_EDITOR' } }),
      prisma.order.count(),
      prisma.ticket.count(),
      prisma.invoice.count(),
      prisma.message.count({ where: { status: 'NEW' } }),
      prisma.message.count(),
      prisma.cmsPage.count(),
      prisma.cmsPage.count({ where: { status: 'PUBLISHED' } }),
      prisma.mediaAsset.count({ where: { archived: false } }),
      prisma.pricingPlan.count({ where: { status: 'PUBLISHED' } }),
      prisma.socialLink.count({ where: { enabled: true } }),
      prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 8, include: { user: { select: { name: true } } } }),
    ]);
    const lastEmail = await prisma.emailDelivery.findFirst({ orderBy: { createdAt: 'desc' } });
    return ok({
      stats: {
        tenants, users: usersCount, siteEditors, orders: ordersCount, tickets: ticketsCount, invoices: invoicesCount,
        messagesNew, messagesTotal, pages, pagesPublished, mediaCount, plansPublished, socialLinks,
      },
      email: { smtpConfigured: smtpConfigured(), lastSend: lastEmail ? { status: lastEmail.status, at: lastEmail.createdAt, to: lastEmail.toEmail } : null },
      auditRecent: auditRecent.map((a) => ({
        id: a.id, action: a.action, entity: a.entity, entityId: a.entityId,
        actor: a.user?.name ?? '—', createdAt: a.createdAt, meta: a.meta,
      })),
      governance: { deploymentGate: 'G1=HOLD', production: 'NO-GO', payments: 'OFF' },
      isSuper,
    });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}
