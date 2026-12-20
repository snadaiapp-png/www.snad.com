import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { clientIp } from '@/lib/auth/session';
import { deliverToSupportInbox, smtpConfigured, supportEmail } from '@/lib/mail';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';

// Public endpoint — receives every message sent from the website contact form.
// Each message is stored in the platform inbox (Message table) and delivered to
// SUPPORT_EMAIL (snad.ai.app@gmail.com) via SMTP when configured.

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

export async function POST(req: NextRequest) {
  try {
    const ip = clientIp(req);
    if (rateLimited(ip)) return fail(429, 'RATE_LIMITED');
    const parsed = await parseBody(req, bodySchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;

    const delivery = await deliverToSupportInbox({
      name: d.name, email: d.email, phone: d.phone ?? null,
      subject: d.subject, body: d.message, locale: d.locale,
    });

    const created = await prisma.message.create({
      data: {
        name: d.name, email: d.email, phone: d.phone ?? null,
        subject: d.subject, body: d.message, locale: d.locale,
        delivery: delivery.status,
        deliveryError: delivery.error ?? null,
        ip,
      },
    });

    await audit({
      tenantId: null, userId: null, action: 'CREATE', entity: 'Message', entityId: created.id,
      meta: { subject: d.subject, delivery: delivery.status, smtp: smtpConfigured() }, ip,
    });

    return ok({ id: created.id, delivery: delivery.status, supportEmail: supportEmail() }, 201);
  } catch (e) {
    return handleApiError(e);
  }
}
