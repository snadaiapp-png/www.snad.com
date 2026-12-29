import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { sanitizeRichText, stripTags } from '@/lib/rich-text';
import { defaultAdminNotificationHtml, defaultAckHtml } from '@/lib/mail';

const KEYS = ['contact_admin', 'contact_ack', 'contact_reply'] as const;

async function GET_impl() {
  try {
    await requirePermission('email.view');
    const rows = await prisma.emailTemplate.findMany();
    const samples: Record<string, string> = {
      contact_admin: defaultAdminNotificationHtml({
        name: 'محمد العمري', email: 'client@example.com', phone: '0555123456',
        subject: 'طلب عرض سعر', body: 'أرغب في عرض سعر لتجارة الإلكترونية.', locale: 'ar',
      }),
      contact_ack: defaultAckHtml({ name: 'محمد العمري', subject: 'طلب عرض سعر' }),
      contact_reply: '<h2>رد من فريق سند</h2><p>مرحبًا، شكرًا لتواصلك — يسعدنا خدمتك.</p>',
    };
    return ok({
      items: KEYS.map((key) => {
        const row = rows.find((r) => r.key === key);
        return row
          ? { key, subjectAr: row.subjectAr, subjectEn: row.subjectEn, bodyHtml: row.bodyHtml, enabled: row.enabled, updatedAt: row.updatedAt, custom: true }
          : { key, subjectAr: key === 'contact_admin' ? 'رسالة جديدة من موقع سند' : key === 'contact_ack' ? 'تم استلام رسالتك — سند' : 'رد فريق سند', subjectEn: key === 'contact_admin' ? 'New website message' : key === 'contact_ack' ? 'We received your message — SNAD' : 'SNAD team reply', bodyHtml: samples[key], enabled: true, updatedAt: null, custom: false };
      }),
      samples,
    });
  } catch (e) {
    return handleApiError(e);
  }
}

const saveSchema = z.object({
  key: z.enum(KEYS),
  subjectAr: z.string().trim().min(2).max(200),
  subjectEn: z.string().trim().min(2).max(200).optional(),
  bodyHtml: z.string().max(30000),
  enabled: z.boolean().default(true),
});

// Preview → Test Send → Save → Publish. Stored HTML is sanitized (no XSS).
async function PUT_impl(req: NextRequest) {
  try {
    const user = await requirePermission('email.manage');
    const parsed = await parseBody(req, saveSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const clean = sanitizeRichText(d.bodyHtml);
    const saved = await prisma.emailTemplate.upsert({
      where: { key: d.key },
      create: { key: d.key, subjectAr: stripTags(d.subjectAr).slice(0, 200), subjectEn: stripTags(d.subjectEn ?? d.subjectAr).slice(0, 200), bodyHtml: clean, enabled: d.enabled, updatedBy: user.id },
      update: { subjectAr: stripTags(d.subjectAr).slice(0, 200), subjectEn: stripTags(d.subjectEn ?? d.subjectAr).slice(0, 200), bodyHtml: clean, enabled: d.enabled, updatedBy: user.id },
    });
    await audit({
      userId: user.id, action: 'UPDATE', entity: 'EmailTemplate', entityId: d.key,
      meta: { enabled: d.enabled, chars: clean.length }, ip: clientIp(req),
    });
    return ok(saved);
  } catch (e) {
    return handleApiError(e);
  }
}

// Preview renders stored/custom template with sample variables (server-side, sanitized output).
async function POST_impl(req: NextRequest) {
  try {
    await requirePermission('email.view');
    const parsed = await parseBody(req, z.object({ key: z.enum(KEYS) }));
    if ('response' in parsed) return parsed.response;
    const row = await prisma.emailTemplate.findUnique({ where: { key: parsed.data.key } });
    return ok({ html: sanitizeRichText(row?.bodyHtml ?? '') || null });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function PUT(...args: Parameters<typeof PUT_impl>) {
  return withRequestScope(() => PUT_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
