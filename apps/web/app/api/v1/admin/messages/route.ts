import { prisma } from '@/lib/db';
import { requirePermission } from '@/lib/auth/session';
import { ok, handleApiError } from '@/lib/api/http';

const DEFAULT_SUPPORT_EMAIL = 'snad.ai.app@gmail.com';

// Platform-admin inbox — every message submitted from the public contact form.
// Isolated by admin.platform permission (platform-level data, not tenant data).
export async function GET() {
  try {
    await requirePermission('admin.platform');
    const messages = await prisma.message.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return ok({
      messages,
      supportEmail: (process.env.SUPPORT_EMAIL ?? '').trim() || DEFAULT_SUPPORT_EMAIL,
      smtpConfigured: Boolean((process.env.SMTP_HOST ?? '').trim()),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
