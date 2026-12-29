import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { deliverContactNotification, deliverContactAck, sendAdminReply, smtpConfigured } from '@/lib/mail';

type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  status: z.enum(['NEW', 'READ', 'RESOLVED', 'ARCHIVED']).optional(),
  retryDelivery: z.boolean().optional(),
});

// Read / resolve / archive a message, or retry the email delivery (never fake).
async function PATCH_impl(req: NextRequest, ctx: Ctx) {
  try {
    const admin = await requirePermission('contacts.manage');
    const { id } = await ctx.params;
    const existing = await prisma.message.findUnique({ where: { id } });
    if (!existing) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { status, retryDelivery } = parsed.data;

    let delivery = existing.delivery;
    let deliveryError = existing.deliveryError;
    if (retryDelivery && smtpConfigured()) {
      const result = await deliverContactNotification({
        id: existing.id, name: existing.name, email: existing.email, phone: existing.phone,
        subject: existing.subject, body: existing.body, locale: existing.locale, createdAt: existing.createdAt,
      });
      delivery = result.status;
      deliveryError = result.error ?? null;
    } else if (retryDelivery) {
      delivery = 'PENDING';
      deliveryError = null;
    }

    const updated = await prisma.message.update({
      where: { id },
      data: { ...(status ? { status } : {}), delivery, deliveryError },
    });
    await audit({
      tenantId: null, userId: admin.id, action: 'STATUS_CHANGE', entity: 'Message', entityId: id,
      meta: { status: updated.status, delivery: updated.delivery, retried: Boolean(retryDelivery) }, ip: clientIp(req),
    });
    return ok({ id: updated.id, status: updated.status, delivery: updated.delivery, deliveryError: updated.deliveryError });
  } catch (e) {
    return handleApiError(e);
  }
}

const replySchema = z.object({
  subject: z.string().trim().min(2).max(200),
  body: z.string().trim().min(2).max(5000),
});

// Admin reply — sent from the admin mailbox identity to the message author.
async function POST_impl(req: NextRequest, ctx: Ctx) {
  try {
    const admin = await requirePermission('contacts.manage');
    const { id } = await ctx.params;
    const message = await prisma.message.findUnique({ where: { id } });
    if (!message) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, replySchema);
    if ('response' in parsed) return parsed.response;

    const result = await sendAdminReply({
      id: message.id, toEmail: message.email,
      subject: parsed.data.subject, body: parsed.data.body,
      adminName: admin.name,
    });
    // Delivery already LEDGERED by the transport in EmailDelivery (never fake).
    await audit({
      userId: admin.id, action: 'CREATE', entity: 'MessageReply', entityId: message.id,
      meta: { messageId: id, to: message.email, delivery: result.status }, ip: clientIp(req),
    });
    return ok({ delivery: result.status, error: result.error ?? null }, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
