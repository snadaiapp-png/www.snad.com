import { NextRequest } from 'next/server';
import { withRequestScope } from '@/lib/db';
import { z } from 'zod';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { getSiteSettings, saveSettingsGroup, SETTING_GROUPS, type SettingsGroup } from '@/lib/site-settings';

const GROUP_PERM: Record<SettingsGroup, 'branding.manage' | 'email.manage' | 'seo.manage' | 'settings.manage'> = {
  branding: 'branding.manage',
  contact: 'settings.manage',
  seo: 'seo.manage',
  email: 'email.manage',
  general: 'settings.manage',
};

async function GET_impl() {
  try {
    await requirePermission('dashboard.view');
    const settings = await getSiteSettings();
    return ok({
      groups: SETTING_GROUPS,
      values: settings,
      // Secrets are never returned — email credentials live in env only.
      emailProvider: (process.env.SMTP_HOST ?? '').trim() ? 'SMTP' : 'NONE',
    });
  } catch (e) {
    return handleApiError(e);
  }
}

const putSchema = z.object({
  group: z.enum(['branding', 'contact', 'seo', 'email', 'general']),
  values: z.record(z.string(), z.string().max(5000)),
});

async function PUT_impl(req: NextRequest) {
  try {
    const user = await requirePermission('dashboard.view'); // base gate; group perm below
    const parsed = await parseBody(req, putSchema);
    if ('response' in parsed) return parsed.response;
    const { group, values } = parsed.data;
    await requirePermission(GROUP_PERM[group]); // 403 when lacking (e.g. editor → branding.manage)
    await saveSettingsGroup(group, values, { id: user.id, name: user.name });
    await audit({
      userId: user.id, action: 'UPDATE', entity: 'SiteSetting', entityId: group,
      meta: { keys: Object.keys(values), group }, ip: clientIp(req),
    });
    return ok({ saved: true });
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
