import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { saveSettingsGroup, SETTING_DEFAULTS } from '@/lib/site-settings';
import { createVersion } from '@/lib/versions';

// Version history for settings groups / CMS pages / pricing plans — GET list, POST restore (append-only).
async function GET_impl(req: NextRequest) {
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

const restoreSchema = z.union([
  z.object({
    entity: z.literal('SiteSetting'),
    entityId: z.enum(['branding', 'contact', 'seo', 'email', 'general']),
    versionNo: z.number().int().min(1),
  }),
  z.object({
    entity: z.literal('CmsPage'),
    entityId: z.string().min(6),
    versionNo: z.number().int().min(1),
  }),
  z.object({
    entity: z.literal('PricingPlan'),
    entityId: z.string().min(6),
    versionNo: z.number().int().min(1),
  }),
]);

/** Restorable column whitelists (never id/slug/audit fields). */
const CMS_PAGE_FIELDS = ['titleAr', 'titleEn', 'status', 'seoTitle', 'seoDescription', 'ogTitle', 'ogDescription', 'ogImageId'] as const;
const PRICING_FIELDS = ['nameAr', 'nameEn', 'basePrice', 'discountPct', 'currency', 'period', 'taxRate', 'trialDays', 'featuresAr', 'featuresEn', 'badgeAr', 'badgeEn', 'featured', 'visible', 'status', 'startsAt', 'endsAt'] as const;

function pick(snapshot: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) if (snapshot[f] !== undefined) out[f] = snapshot[f];
  return out;
}

async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('dashboard.view');
    const parsed = await parseBody(req, restoreSchema);
    if ('response' in parsed) return parsed.response;
    const { entity, entityId, versionNo } = parsed.data;

    const version = await prisma.entityVersion.findFirst({
      where: { entity, entityId, versionNo },
    });
    if (!version) return fail(404, 'VERSION_NOT_FOUND');
    let snapshot: Record<string, unknown>;
    try { snapshot = JSON.parse(version.snapshot); } catch { return fail(422, 'CORRUPT_SNAPSHOT'); }

    if (entity === 'CmsPage') {
      // Restore page-level fields (sections are restored via their own editing
      // flow). Restore creates a NEW version — audit history is never erased.
      await requirePermission('content.manage');
      const page = await prisma.cmsPage.findUnique({ where: { id: entityId } });
      if (!page) return fail(404, 'PAGE_NOT_FOUND');
      const restored = pick(snapshot, CMS_PAGE_FIELDS);
      const updated = await prisma.cmsPage.update({
        where: { id: entityId },
        data: { ...restored, updatedBy: user.id } as Record<string, unknown>,
      });
      await createVersion('CmsPage', entityId, updated, `page-restored-from-v${versionNo}`, { id: user.id, name: user.name });
      await audit({ userId: user.id, action: 'UPDATE', entity: 'CmsPage', entityId, meta: { restored: versionNo }, ip: clientIp(req) });
      return ok({ restored: versionNo, entity });
    }

    if (entity === 'PricingPlan') {
      await requirePermission('pricing.manage');
      const plan = await prisma.pricingPlan.findUnique({ where: { id: entityId } });
      if (!plan) return fail(404, 'PLAN_NOT_FOUND');
      const restored = pick(snapshot, PRICING_FIELDS);
      const data: Record<string, unknown> = { ...restored, updatedBy: user.id };
      if (typeof data.startsAt === 'string') data.startsAt = data.startsAt ? new Date(data.startsAt) : null;
      if (typeof data.endsAt === 'string') data.endsAt = data.endsAt ? new Date(data.endsAt) : null;
      const updated = await prisma.pricingPlan.update({ where: { id: entityId }, data });
      await createVersion('PricingPlan', entityId, updated, `plan-restored-from-v${versionNo}`, { id: user.id, name: user.name });
      await audit({ userId: user.id, action: 'UPDATE', entity: 'PricingPlan', entityId, meta: { restored: versionNo }, ip: clientIp(req) });
      return ok({ restored: versionNo, entity });
    }

    await requirePermission(entityId === 'seo' ? 'seo.manage' : entityId === 'branding' ? 'branding.manage' : entityId === 'email' ? 'email.manage' : 'settings.manage');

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

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
