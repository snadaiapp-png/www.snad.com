/**
 * SNAD — Outbound email transport + templates.
 *
 * Every website message is delivered to the admin mailbox
 * (site setting contact.email, default snad.ai.app@gmail.com).
 *
 * Delivery modes (honest, never fake success):
 *  - SMTP configured (SMTP_HOST + credentials)  → real delivery via nodemailer → SENT
 *  - SMTP not configured                        → PENDING (message stays in the platform
 *                                                 inbox; delivery retriable from admin)
 *  - SMTP configured but send fails             → FAILED (error recorded, masked in UI)
 *
 * Credentials live ONLY in environment variables. Gmail accounts should use an
 * App Password (https://myaccount.google.com/apppasswords), never the account password.
 */
import type { Transporter } from 'nodemailer';
import { prisma } from '@/lib/db';
import { getSiteSettings } from '@/lib/site-settings';
import { sanitizeRichText, stripTags } from '@/lib/rich-text';

export const DEFAULT_SUPPORT_EMAIL = 'snad.ai.app@gmail.com';

export function supportEmailFromEnv(): string {
  return (process.env.SUPPORT_EMAIL ?? '').trim() || DEFAULT_SUPPORT_EMAIL;
}

/** The admin mailbox = site setting contact.email, falling back to env/default. */
export async function supportEmail(): Promise<string> {
  const s = await getSiteSettings();
  return (s['contact.email'] ?? '').trim() || supportEmailFromEnv();
}

export function smtpConfigured(): boolean {
  return Boolean((process.env.SMTP_HOST ?? '').trim());
}

export type DeliveryResult = { status: 'SENT' | 'PENDING' | 'FAILED'; error?: string };

let cachedTransport: Transporter | null = null;

function getTransport(): Transporter | null {
  const host = (process.env.SMTP_HOST ?? '').trim();
  if (!host) return null;
  if (cachedTransport) return cachedTransport;
  const nodemailer = require('nodemailer') as typeof import('nodemailer');
  const port = Number((process.env.SMTP_PORT ?? '587').trim() || '587');
  const user = (process.env.SMTP_USER ?? '').trim();
  const pass = (process.env.SMTP_PASS ?? '').trim();
  cachedTransport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: user && pass ? { user, pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
  });
  return cachedTransport;
}

/** Verify the SMTP connection without sending a message (admin diagnostics). */
export async function verifySmtp(): Promise<{ ok: boolean; error?: string }> {
  const t = getTransport();
  if (!t) return { ok: false, error: 'SMTP_NOT_CONFIGURED' };
  try {
    await t.verify();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: maskError(e) };
  }
}

/** Mask anything that could leak credentials in UI/log surfaces. */
export function maskError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg
    .replace(/(:\/\/[^:]+:)[^@]+@/g, '$1***@')
    .replace(/(password|pass|token|secret)=[^&\s"']+/gi, '$1=***')
    .slice(0, 300);
}

async function senderFrom(): Promise<string> {
  const s = await getSiteSettings();
  const name = (s['email.senderName'] ?? '').trim() || 'SNAD Website';
  const from = (process.env.SMTP_FROM ?? '').trim();
  if (from) return from;
  const box = (process.env.SMTP_USER ?? '').trim() || (await supportEmail());
  return `${name} <${box}>`;
}

async function replyToFrom(): Promise<string | undefined> {
  const s = await getSiteSettings();
  const r = (s['email.replyTo'] ?? '').trim();
  return r || undefined;
}

/**
 * Core send: renders, sends, and LEDGERS the attempt in EmailDelivery.
 * Never throws — returns an honest DeliveryResult.
 */
async function sendTemplated(opts: {
  templateKey: string; toEmail: string; subject: string; html: string;
  relatedType?: string; relatedId?: string;
}): Promise<DeliveryResult> {
  const transport = getTransport();
  const log = async (status: 'SENT' | 'PENDING' | 'FAILED', error?: string) => {
    try {
      await prisma.emailDelivery.create({
        data: {
          templateKey: opts.templateKey, toEmail: opts.toEmail, subject: stripTags(opts.subject).slice(0, 200),
          status, error: error ?? null, relatedType: opts.relatedType ?? null, relatedId: opts.relatedId ?? null,
        },
      });
    } catch (e) { console.error('[mail] delivery log failed', e); }
  };
  if (!transport) { await log('PENDING'); return { status: 'PENDING' }; }
  try {
    await transport.sendMail({
      from: await senderFrom(),
      to: opts.toEmail,
      replyTo: await replyToFrom(),
      subject: stripTags(opts.subject).slice(0, 200),
      html: sanitizeRichText(opts.html),
      text: stripTags(opts.html).slice(0, 5000),
    });
    await log('SENT');
    return { status: 'SENT' };
  } catch (e) {
    const masked = maskError(e);
    await log('FAILED', masked);
    return { status: 'FAILED', error: masked };
  }
}

// ---------- Template defaults (editable in Admin → Email → Templates) ----------

export function defaultAdminNotificationHtml(m: {
  name: string; email: string; phone?: string | null; subject: string; body: string; locale: string; createdAt?: Date;
}): string {
  return [
    '<h2>رسالة جديدة من موقع SNAD</h2>',
    '<table border="0" cellpadding="6" cellspacing="0">',
    `<tr><td><strong>الاسم:</strong></td><td>${escape(m.name)}</td></tr>`,
    `<tr><td><strong>البريد:</strong></td><td>${escape(m.email)}</td></tr>`,
    `<tr><td><strong>الجوال:</strong></td><td>${escape(m.phone || '—')}</td></tr>`,
    `<tr><td><strong>الموضوع:</strong></td><td>${escape(m.subject)}</td></tr>`,
    `<tr><td><strong>اللغة:</strong></td><td>${escape(m.locale)}</td></tr>`,
    `<tr><td><strong>الوقت:</strong></td><td>${escape((m.createdAt ?? new Date()).toISOString())}</td></tr>`,
    '</table>',
    '<hr /><p>' + escape(m.body).replace(/\n/g, '<br />') + '</p>',
  ].join('');
}

export function defaultAckHtml(m: { name: string; subject: string }): string {
  return [
    '<h2>شكرًا لتواصلك مع سند</h2>',
    `<p>مرحبًا ${escape(m.name)}،</p>`,
    '<p>لقد استلمنا رسالتك بنجاح، وسيتواصل معك فريق سند في أقرب وقت.</p>',
    `<p><strong>موضوع رسالتك:</strong> ${escape(m.subject)}</p>`,
    '<p>فريق سند — SNAD</p>',
  ].join('');
}

function escape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function loadTemplate(key: string): Promise<{ subjectAr: string; subjectEn: string; bodyHtml: string; enabled: boolean } | null> {
  const t = await prisma.emailTemplate.findUnique({ where: { key } });
  return t;
}

/** Admin notification: website contact → admin mailbox (contact.email). */
export async function deliverContactNotification(m: {
  id: string; name: string; email: string; phone?: string | null; subject: string; body: string; locale: string; createdAt?: Date;
}): Promise<DeliveryResult> {
  const to = await supportEmail();
  const tpl = await loadTemplate('contact_admin');
  const html = tpl && tpl.enabled && tpl.bodyHtml
    ? interpolate(tpl.bodyHtml, { name: m.name, email: m.email, phone: m.phone ?? '', subject: m.subject, message: m.body, time: (m.createdAt ?? new Date()).toISOString() })
    : defaultAdminNotificationHtml(m);
  const subject = `[SNAD Website] ${m.subject}`;
  return sendTemplated({ templateKey: 'contact_admin', toEmail: to, subject, html, relatedType: 'Message', relatedId: m.id });
}

/** Visitor acknowledgement: confirms receipt of the contact message. */
export async function deliverContactAck(m: {
  id: string; name: string; email: string; subject: string;
}): Promise<DeliveryResult> {
  const tpl = await loadTemplate('contact_ack');
  const subjectAr = tpl?.subjectAr || 'تم استلام رسالتك — سند';
  const html = tpl && tpl.enabled && tpl.bodyHtml
    ? interpolate(tpl.bodyHtml, { name: m.name, subject: m.subject })
    : defaultAckHtml(m);
  return sendTemplated({ templateKey: 'contact_ack', toEmail: m.email, subject: subjectAr, html, relatedType: 'Message', relatedId: m.id });
}

/** Admin reply to a website message — delivered to the visitor. */
export async function sendAdminReply(m: {
  id: string; toEmail: string; subject: string; body: string; adminName: string;
}): Promise<DeliveryResult> {
  return sendTemplated({
    templateKey: 'contact_reply',
    toEmail: m.toEmail,
    subject: `رد فريق سند: ${m.subject}`,
    html: [
      '<h2>رد من فريق سند</h2>',
      `<p>مرحبًا،</p>`,
      '<p>' + escape(m.body).replace(/\n/g, '<br />') + '</p>',
      `<p>— ${escape(m.adminName)} — فريق سند SNAD</p>`,
    ].join(''),
    relatedType: 'Message', relatedId: m.id,
  });
}

/** Test send from Admin → Email (admin-provided target address). */
export async function sendTestEmail(toEmail: string): Promise<DeliveryResult> {
  return sendTemplated({
    templateKey: 'test',
    toEmail,
    subject: 'SNAD — رسالة اختبار من مركز التحكم',
    html: '<h2>رسالة اختبار</h2><p>إذا وصلك هذا البريد فإعدادات البريد تعمل بشكل صحيح.</p>',
  });
}

/** {{var}} interpolation for stored templates (values are escaped, HTML structure kept). */
function interpolate(html: string, vars: Record<string, string>): string {
  return html.replace(/\{\{\s*(\w+)\s*\}\}/g, (_full, key: string) => escape(vars[key] ?? ''));
}

/** Legacy single-shot delivery used by the public contact route (kept for compatibility). */
export async function deliverToSupportInbox(m: {
  id?: string; name: string; email: string; phone?: string | null; subject: string; body: string; locale: string; createdAt?: Date;
}): Promise<DeliveryResult> {
  return deliverContactNotification({
    id: m.id ?? 'legacy', name: m.name, email: m.email, phone: m.phone ?? null,
    subject: m.subject, body: m.body, locale: m.locale, createdAt: m.createdAt,
  });
}
