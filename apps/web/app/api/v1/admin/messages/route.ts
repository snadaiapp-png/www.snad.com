import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, handleApiError, paginationParams } from '@/lib/api/http';
import { supportEmail, smtpConfigured } from '@/lib/mail';

// Admin → Contact Messages inbox (durable DB records + delivery status).
async function GET_impl(req: NextRequest) {
  try {
    await requirePermission('contacts.view');
    const url = new URL(req.url);
    const { page, pageSize, skip, take } = paginationParams(url, 15);
    const q = (url.searchParams.get('q') ?? '').trim();
    const status = url.searchParams.get('status') ?? '';
    const delivery = url.searchParams.get('delivery') ?? '';
    const where = {
      ...(status && status !== 'ALL' ? { status } : {}),
      ...(delivery && delivery !== 'ALL' ? { delivery } : {}),
      ...(q ? {
        OR: [
          { name: { contains: q, mode: 'insensitive' as const } }, { email: { contains: q, mode: 'insensitive' as const } },
          { subject: { contains: q, mode: 'insensitive' as const } }, { body: { contains: q, mode: 'insensitive' as const } },
        ],
      } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.message.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
      prisma.message.count({ where }),
    ]);
    return ok({
      items: rows, page, pageSize, total,
      supportEmail: await supportEmail(), smtpConfigured: smtpConfigured(),
    });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}
