import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, handleApiError, paginationParams } from '@/lib/api/http';
import { supportEmail, smtpConfigured } from '@/lib/mail';

// Admin → Contact Messages inbox (durable DB records + delivery status).
export async function GET(req: NextRequest) {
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
          { name: { contains: q } }, { email: { contains: q } },
          { subject: { contains: q } }, { body: { contains: q } },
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
