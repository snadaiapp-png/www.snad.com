/**
 * SNAD — Outbound email transport.
 *
 * All website messages are delivered to the support mailbox
 * (SUPPORT_EMAIL, default snad.ai.app@gmail.com).
 *
 * Delivery modes:
 *  - SMTP configured (SMTP_HOST + credentials)  → real delivery via nodemailer → SENT
 *  - SMTP not configured                        → PENDING (message stays in the platform
 *                                                 inbox; never a fake success)
 *  - SMTP configured but send fails             → FAILED (error recorded on the message)
 */
import type { Transporter } from 'nodemailer';

export const DEFAULT_SUPPORT_EMAIL = 'snad.ai.app@gmail.com';

export function supportEmail(): string {
  return (process.env.SUPPORT_EMAIL ?? '').trim() || DEFAULT_SUPPORT_EMAIL;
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
  // eslint-disable-next-line @typescript-eslint/no-var-requires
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

export async function deliverToSupportInbox(m: {
  name: string; email: string; phone?: string | null; subject: string; body: string; locale: string;
}): Promise<DeliveryResult> {
  const transport = getTransport();
  if (!transport) return { status: 'PENDING' };
  try {
    const from = (process.env.SMTP_FROM ?? '').trim() || (process.env.SMTP_USER ?? '').trim() || `SNAD Website <${supportEmail()}>`;
    await transport.sendMail({
      from,
      to: supportEmail(),
      replyTo: m.email,
      subject: `[SNAD Website] ${m.subject}`,
      text: [
        `New message from the SNAD website contact form`,
        `----------------------------------------`,
        `Name:    ${m.name}`,
        `Email:   ${m.email}`,
        `Phone:   ${m.phone || '—'}`,
        `Locale:  ${m.locale}`,
        `Subject: ${m.subject}`,
        ``,
        m.body,
      ].join('\n'),
    });
    return { status: 'SENT' };
  } catch (e) {
    return { status: 'FAILED', error: e instanceof Error ? e.message : String(e) };
  }
}
