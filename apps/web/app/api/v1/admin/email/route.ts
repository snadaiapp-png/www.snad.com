import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission } from '@/lib/auth/session';
import { ok, handleApiError } from '@/lib/api/http';
import { smtpConfigured, supportEmail, verifySmtp } from '@/lib/mail';
import { getSettingsGroup } from '@/lib/site-settings';

// Admin → Integrations → Email. Secrets NEVER returned — only display config + honest status.
async function GET_impl() {
  try {
    await requirePermission('email.view');
    const [display, lastSends, errorCount] = await Promise.all([
      getSettingsGroup('email'),
      prisma.emailDelivery.findMany({ orderBy: { createdAt: 'desc' }, take: 15 }),
      prisma.emailDelivery.count({ where: { status: 'FAILED' } }),
    ]);
    const verify = smtpConfigured() ? await verifySmtp() : { ok: false, error: 'SMTP_NOT_CONFIGURED' };
    return ok({
      provider: smtpConfigured() ? 'SMTP' : 'NONE',
      senderName: display['email.senderName'] || 'SNAD Website',
      senderEmail: (process.env.SMTP_USER ?? '').trim() || (await supportEmail()),
      replyTo: display['email.replyTo'] || (await supportEmail()),
      adminInbox: await supportEmail(),
      connection: smtpConfigured()
        ? { status: verify.ok ? 'CONNECTED' : 'UNVERIFIED', error: verify.error ?? null }
        : { status: 'NOT_CONNECTED', error: 'SMTP_NOT_CONFIGURED' },
      lastSuccessfulSend: lastSends.find((d) => d.status === 'SENT')?.createdAt ?? null,
      lastError: lastSends.find((d) => d.status === 'FAILED')
        ? { at: lastSends.find((d) => d.status === 'FAILED')!.createdAt, error: lastSends.find((d) => d.status === 'FAILED')!.error }
        : null,
      failedCount: errorCount,
      deliveries: lastSends.map((d) => ({ id: d.id, templateKey: d.templateKey, toEmail: d.toEmail, status: d.status, error: d.error, createdAt: d.createdAt })),
      requiredEnv: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SUPPORT_EMAIL'],
      helpNote: 'Gmail: استخدم App Password من https://myaccount.google.com/apppasswords — لا تستخدم كلمة المرور العادية.',
    });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}
