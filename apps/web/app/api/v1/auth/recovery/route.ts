import { after, type NextRequest } from 'next/server';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { authClient } from '@/lib/db';
import { clientIp } from '@/lib/auth/session';
import { hashPassword } from '@/lib/security/passwords';
import { rateLimit } from '@/lib/security/rate-limit';
import { ok, fail, parseBody } from '@/lib/api/http';

const email = z.string().trim().email().max(190).toLowerCase();
const input = z.discriminatedUnion('action', [
  z.object({ action: z.literal('request'), email }),
  z.object({ action: z.literal('confirm'), email, code: z.string().trim().regex(/^[a-f0-9]{48}$/),
    password: z.string().min(12).max(100).refine(s => s.trim().length >= 12) }),
]);
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export async function POST(req: NextRequest) {
  if (!req.headers.get('content-type')?.startsWith('application/json')) return fail(415, 'JSON_REQUIRED');
  if (!rateLimit('recovery:ip:' + clientIp(req), 20, 900000).allowed) return fail(429, 'RATE_LIMITED');
  const parsed = await parseBody(req, input);
  if ('response' in parsed) return parsed.response;
  const data = parsed.data;
  const address = data.email;
  const host = process.env.SMTP_HOST?.trim();
  const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim();
  if (!host || !from || process.env.SANAD_RECOVERY_ENABLED !== '1') return fail(503, 'RECOVERY_UNAVAILABLE');
  try {
    const auth = authClient();
    if (data.action === 'request') {
      const code = randomBytes(24).toString('hex');
      if (!rateLimit('recovery:mail:' + digest(address), 4, 900000).allowed) return ok({ accepted: true });
      const rows = await auth.$queryRaw<{ recipient: string | null }[]>`
        SELECT sanad_recovery.issue(${address}::text, ${digest(code)}::text) AS recipient`;
      const recipient = rows[0]?.recipient;
      if (recipient) after(async () => {
        try {
          const mail = await import('nodemailer');
          const port = Number(process.env.SMTP_PORT || '587');
          const transport = mail.createTransport({ host, port, secure: port === 465, requireTLS: true,
            connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000,
            auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined });
          await transport.sendMail({ from, to: { name: '', address: recipient }, subject: 'سند | Password reset',
            text: 'أدخل هذا الرمز في شاشة سند خلال 15 دقيقة. لا تشاركه. تجاهل الرسالة إذا لم تطلبها.\n\n' +
              code + '\n\nEnter this code in SNAD within 15 minutes. Never share it. Ignore unsolicited requests.' });
        } catch { console.error('RECOVERY_DELIVERY_FAILED'); }
      });
      return ok({ accepted: true });
    }
    const rows = await auth.$queryRaw<{ changed: boolean }[]>`
      SELECT sanad_recovery.consume(${address}::text, ${digest(data.code)}::text, ${hashPassword(data.password)}::text) AS changed`;
    return rows[0]?.changed ? ok({ changed: true }) : fail(400, 'INVALID_OR_EXPIRED');
  } catch { return fail(503, 'RECOVERY_UNAVAILABLE'); }
}
