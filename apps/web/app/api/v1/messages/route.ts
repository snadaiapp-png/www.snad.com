import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { audit } from '@/lib/audit';
import { clientIp } from '@/lib/auth/session';
import { deliverContactNotification, deliverContactAck, smtpConfigured, supportEmail } from '@/lib/mail';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';

// Public endpoint — receives every message sent from the website contact form.
// Flow: validate → store (durable DB record) → email the admin mailbox
// (site setting contact.email = snad.ai.app@gmail.com) → acknowledge the
// visitor. Delivery status is stored honestly; a failed email never loses
// the message (it stays in the admin inbox for retry).

const bodySchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  phone: z.string().trim().max(24).optional(),
  subject: z.string().trim().min(2).max(120),
  message: z.string().trim().min(10).max(2000),
  locale: z.enum(['ar', 'en']).default('ar'),
});

// Simple in-memory throttle: 5 messages per 10 minutes per IP (spam guard).
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const hits = new Map<string, { count: number; resetAt: number }>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const rec = hits.get(ip);
  if (!rec || rec.resetAt < now) {
    hits.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  rec.count += 1;
  return rec.count > MAX_PER_WINDOW;
}

async function POST_impl(req: NextRequest) {
  try {
    const ip = clientIp(req);
    if (rateLimited(ip)) return fail(429, 'RATE_LIMITED');
    const parsed = await parseBody(req, bodySchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;

    // 1) Durable record first — the message is never lost even if email fails.
    const created = await prisma.message.create({
      data: {
        name: d.name, email: d.email, phone: d.phone ?? null,
        subject: d.subject, body: d.message, locale: d.locale,
        delivery: 'PENDING',
        ip,
      },
    });

    // 2) Admin mailbox notification (contact.email → snad.ai.app@gmail.com).
    const delivery = await deliverContactNotification({
      id: created.id, name: d.name, email: d.email, phone: d.phone ?? null,
      subject: d.subject, body: d.message, locale: d.locale, createdAt: created.createdAt,
    });
    await prisma.message.update({
      where: { id: created.id },
      data: { delivery: delivery.status, deliveryError: delivery.error ?? null },
    });

    // 3) Visitor acknowledgement (best-effort; status recorded in EmailDelivery).
    await deliverContactAck({ id: created.id, name: d.name, email: d.email, subject: d.subject });

    await audit({
      tenantId: null, userId: null, action: 'CREATE', entity: 'Message', entityId: created.id,
      meta: { subject: d.subject, delivery: delivery.status, smtp: smtpConfigured() }, ip,
    });

    return ok({ id: created.id, delivery: delivery.status, supportEmail: await supportEmail() }, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
