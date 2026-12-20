import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { saveSettingsGroup, SETTING_DEFAULTS } from '@/lib/site-settings';

// Version history for settings groups / CMS pages / pricing plans — GET list, POST restore (append-only).
export async function GET(req: NextRequest) {
  try {
    await requirePermission('dashboard.view');
    const url = new URL(req.url);
    const entity = url.searchParams.get('entity') ?? 'SiteSetting';
    const entityId = url.searchParams.get('entityId') ?? 'branding';
    if (!['SiteSetting', 'CmsPage', 'PricingPlan'].includes(entity)) return fail(422, 'INVALID_ENTITY');
    const versions = await prisma.entityVersion.findMany({
      where: { entity, entityId },
      orderBy: { versionNo: 'desc' },
      take: 30,
    });
    return ok({ versions });
  } catch (e) {
    return handleApiError(e);
  }
}

const restoreSchema = z.object({
  entity: z.literal('SiteSetting'),
  entityId: z.enum(['branding', 'contact', 'seo', 'email', 'general']),
  versionNo: z.number().int().min(1),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('dashboard.view');
    const parsed = await parseBody(req, restoreSchema);
    if ('response' in parsed) return parsed.response;
    const { entity, entityId, versionNo } = parsed.data;
    await requirePermission(entityId === 'seo' ? 'seo.manage' : entityId === 'branding' ? 'branding.manage' : entityId === 'email' ? 'email.manage' : 'settings.manage');

    const version = await prisma.entityVersion.findFirst({
      where: { entity, entityId, versionNo },
    });
    if (!version) return fail(404, 'VERSION_NOT_FOUND');
    let snapshot: Record<string, unknown>;
    try { snapshot = JSON.parse(version.snapshot); } catch { return fail(422, 'CORRUPT_SNAPSHOT'); }

    const values: Record<string, string> = {};
    for (const [k, v] of Object.entries(snapshot)) if (typeof v === 'string') values[k] = v;
    for (const [k, v] of Object.entries(SETTING_DEFAULTS)) if (values[k] === undefined && k.startsWith(entityId)) values[k] = v;

    await saveSettingsGroup(entityId, values, { id: user.id, name: user.name });
    await audit({
      userId: user.id, action: 'UPDATE', entity: 'SiteSetting', entityId,
      meta: { restored: versionNo }, ip: clientIp(req),
    });
    return ok({ restored: versionNo });
  } catch (e) {
    return handleApiError(e);
  }
}
